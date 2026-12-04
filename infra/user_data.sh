#!/bin/bash
# EC2 boot script: runs ONCE, as root, on the instance's first boot (cloud-init).
# Rendered by Terraform's templatefile(): dollar-brace values are filled in by Terraform;
# a doubled dollar-brace becomes a normal bash variable after rendering.
# Output goes to /var/log/cloud-init-output.log. Never add "set -x": it would print the API keys there.
set -euo pipefail

REGION="${region}"
HOST="${site_host}"
REPO_URL="${repo_url}"
REPO_REF="${repo_ref}"
VOLUME_ID="${data_volume_id}"
APP_DIR=/opt/pandrium-scout

echo "== 1/5 Docker, Compose, Buildx, git"
dnf install -y docker git
PLUGINS=/usr/local/lib/docker/cli-plugins
mkdir -p "$PLUGINS"
curl -fsSL -o "$PLUGINS/docker-compose" \
  https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64
# Latest buildx tag: GitHub redirects /releases/latest -> /releases/tag/vX.Y.Z; keep the last part.
# (No "curl | grep" pipe: grep stopping early breaks curl, and pipefail would abort the script.)
BUILDX=$(curl -fsSLI -o /dev/null -w '%%{url_effective}' https://github.com/docker/buildx/releases/latest)
BUILDX=$${BUILDX##*/}
curl -fsSL -o "$PLUGINS/docker-buildx" \
  "https://github.com/docker/buildx/releases/download/$BUILDX/buildx-$BUILDX.linux-amd64"
chmod +x "$PLUGINS"/*
systemctl enable --now docker

# 1 GB swap: the frontend build is memory-hungry for a 2 GB machine.
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 2/5 Data volume -> /data"
# On t3 (Nitro) the EBS volume appears as NVMe; its serial is the volume id without the dash.
DEV="/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_$${VOLUME_ID//-/}"
for _ in $(seq 1 180); do [ -e "$DEV" ] && break; sleep 5; done   # wait up to 15 min
[ -e "$DEV" ] || { echo "data volume never attached"; exit 1; }
blkid "$DEV" >/dev/null || mkfs.xfs -q "$DEV"   # format ONLY if blank: an existing volume keeps its chats
UUID=$(blkid -s UUID -o value "$DEV")
mkdir -p /data
grep -q "$UUID" /etc/fstab || echo "UUID=$UUID /data xfs defaults,nofail 0 2" >> /etc/fstab
systemctl daemon-reload
mount -a
mkdir -p /data/scout /data/caddy
chown 10001:10001 /data/scout   # uid of the non-root "scout" user inside the app container

echo "== 3/5 Code"
git clone --depth 1 --branch "$REPO_REF" "$REPO_URL" "$APP_DIR"

echo "== 4/5 Secrets: SSM Parameter Store -> .env (readable by root only)"
get_param() {
  # Retry: a brand-new IAM role can take a few seconds to become usable.
  for _ in $(seq 1 12); do
    aws ssm get-parameter --region "$REGION" --name "/pandrium-scout/$1" \
      --with-decryption --query Parameter.Value --output text 2>/dev/null && return 0
    sleep 5
  done
  echo "could not read /pandrium-scout/$1" >&2
  return 1
}
GROQ=$(get_param GROQ_API_KEY)
TAVILY=$(get_param TAVILY_API_KEY)
umask 077
cat > "$APP_DIR/.env" <<EOF
GROQ_API_KEY=$GROQ
TAVILY_API_KEY=$TAVILY
SITE_ADDRESS=$HOST
SEARXNG_SECRET=$(openssl rand -hex 32)
EOF
unset GROQ TAVILY

echo "== 5/5 Build + start (first build takes a few minutes)"
cd "$APP_DIR"
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
echo "== Done: https://$HOST"
