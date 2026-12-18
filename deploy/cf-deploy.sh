#!/usr/bin/env bash
# End-to-end AWS CloudFormation + EC2 SSM (Caddy HTTPS/WSS) + S3 + AWS Amplify Hosting deployer for TAPRI.FM.
# Safe to re-run idempotently. Never stores secrets inside git.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TEMPLATE_FILE="${REPO_ROOT}/infra/tapri-fm.yaml"
STATE_DIR="${REPO_ROOT}/.aws-deploy-state"
SECRETS_FILE="${STATE_DIR}/secrets.env"

STACK_NAME="${STACK_NAME:-tapri-fm-prod}"
AWS_REGION="${AWS_REGION:-ap-south-1}"
ENVIRONMENT_NAME="${ENVIRONMENT_NAME:-prod}"
INSTANCE_TYPE="${INSTANCE_TYPE:-t3.micro}"

mkdir -p "${STATE_DIR}"
chmod 700 "${STATE_DIR}"

if [[ ! -f "${TEMPLATE_FILE}" ]]; then
  echo "ERROR: Missing CloudFormation template: ${TEMPLATE_FILE}" >&2
  exit 1
fi

if ! command -v aws >/dev/null 2>&1; then
  echo "ERROR: aws CLI is required." >&2
  exit 1
fi

if [[ -f "${SECRETS_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${SECRETS_FILE}"
fi

if [[ -z "${JWT_SECRET:-}" ]]; then
  JWT_SECRET="$(openssl rand -hex 24)"
fi
if [[ -z "${ORIGIN_VERIFY_SECRET:-}" ]]; then
  ORIGIN_VERIFY_SECRET="$(openssl rand -hex 24)"
fi

cat > "${SECRETS_FILE}" <<EOF
JWT_SECRET=${JWT_SECRET}
ORIGIN_VERIFY_SECRET=${ORIGIN_VERIFY_SECRET}
EOF
chmod 600 "${SECRETS_FILE}"

echo "[1/7] Validating CloudFormation template (${AWS_REGION})..."
aws cloudformation validate-template \
  --region "${AWS_REGION}" \
  --template-body "file://${TEMPLATE_FILE}" >/dev/null

VPC_ID="${VPC_ID:-$(aws ec2 describe-vpcs --region "${AWS_REGION}" --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)}"
if [[ -z "${VPC_ID}" || "${VPC_ID}" == "None" ]]; then
  echo "ERROR: No default VPC found in ${AWS_REGION}. Set VPC_ID explicitly." >&2
  exit 1
fi

SUBNET_ID="${SUBNET_ID:-$(aws ec2 describe-subnets --region "${AWS_REGION}" --filters "Name=vpc-id,Values=${VPC_ID}" Name=map-public-ip-on-launch,Values=true --query 'Subnets[0].SubnetId' --output text)}"
if [[ -z "${SUBNET_ID}" || "${SUBNET_ID}" == "None" ]]; then
  SUBNET_ID="$(aws ec2 describe-subnets --region "${AWS_REGION}" --filters "Name=vpc-id,Values=${VPC_ID}" --query 'Subnets[0].SubnetId' --output text)"
fi

echo "[2/7] Deploying CloudFormation stack '${STACK_NAME}' (VPC=${VPC_ID}, Subnet=${SUBNET_ID}, Instance=${INSTANCE_TYPE})..."
aws cloudformation deploy \
  --region "${AWS_REGION}" \
  --stack-name "${STACK_NAME}" \
  --template-file "${TEMPLATE_FILE}" \
  --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
    ProjectName=tapri-fm \
    EnvironmentName="${ENVIRONMENT_NAME}" \
    VpcId="${VPC_ID}" \
    SubnetId="${SUBNET_ID}" \
    InstanceType="${INSTANCE_TYPE}" \
    JwtSecret="${JWT_SECRET}" \
    OriginVerifySecret="${ORIGIN_VERIFY_SECRET}" \
    AllowedOrigins="${ALLOWED_ORIGINS:-https://localhost}"

get_output() {
  local key="$1"
  aws cloudformation describe-stacks \
    --region "${AWS_REGION}" \
    --stack-name "${STACK_NAME}" \
    --query "Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue | [0]" \
    --output text
}

DYNAMO_TABLE="$(get_output DynamoTableName)"
MEDIA_BUCKET="$(get_output MediaBucketName)"
ARTIFACTS_BUCKET="$(get_output ArtifactsBucketName)"
EC2_ID="$(get_output Ec2InstanceId)"
API_DOMAIN="$(get_output ApiDomain)"
API_URL="$(get_output ApiUrl)"
WS_URL="$(get_output WebSocketUrl)"
MEDIA_URL="$(get_output MediaBaseUrl)"
AMPLIFY_APP_ID="$(get_output AmplifyAppId)"
AMPLIFY_BRANCH="$(get_output AmplifyBranchName)"
AMPLIFY_URL="$(get_output AmplifyUrl)"

LIVE_ALLOWED_ORIGINS="${AMPLIFY_URL},${API_URL}"

echo "[3/7] Building backend locally & creating runtime artifact bundle..."
npm --prefix "${REPO_ROOT}" --workspace backend run build

STAGE_DIR="$(mktemp -d)"
ARCHIVE_PATH="${STATE_DIR}/tapri-backend-bundle.tar.gz"
trap 'rm -rf "${STAGE_DIR}"' EXIT

mkdir -p "${STAGE_DIR}/backend" "${STAGE_DIR}/shared" "${STAGE_DIR}/frontend" "${STAGE_DIR}/qa" "${STAGE_DIR}/deploy" "${STAGE_DIR}/audio"
cp -a "${REPO_ROOT}/package.json" "${STAGE_DIR}/"
cp -a "${REPO_ROOT}/package-lock.json" "${STAGE_DIR}/"
cp -a "${REPO_ROOT}/shared/package.json" "${STAGE_DIR}/shared/"
cp -a "${REPO_ROOT}/backend/package.json" "${STAGE_DIR}/backend/"
cp -a "${REPO_ROOT}/backend/dist" "${STAGE_DIR}/backend/"
cp -a "${REPO_ROOT}/frontend/package.json" "${STAGE_DIR}/frontend/"
cp -a "${REPO_ROOT}/qa/package.json" "${STAGE_DIR}/qa/"
cp -a "${REPO_ROOT}/deploy/ecosystem.config.cjs" "${STAGE_DIR}/deploy/"
cp -a "${REPO_ROOT}/frontend/public/audio/." "${STAGE_DIR}/audio/"

tar -C "${STAGE_DIR}" -czf "${ARCHIVE_PATH}" .
ARTIFACT_KEY="releases/tapri-backend-$(date -u +%Y%m%d%H%M%S).tar.gz"

echo "[4/7] Uploading backend bundle to s3://${ARTIFACTS_BUCKET}/${ARTIFACT_KEY}..."
aws s3 cp "${ARCHIVE_PATH}" "s3://${ARTIFACTS_BUCKET}/${ARTIFACT_KEY}" --region "${AWS_REGION}"

echo "[5/7] Waiting for EC2 SSM agent online & bootstrap completion (${EC2_ID})..."
for attempt in $(seq 1 40); do
  SSM_STATUS="$(aws ssm describe-instance-information \
    --region "${AWS_REGION}" \
    --filters "Key=InstanceIds,Values=${EC2_ID}" \
    --query 'InstanceInformationList[0].PingStatus' \
    --output text 2>/dev/null || echo 'None')"
  if [[ "${SSM_STATUS}" == "Online" ]]; then
    break
  fi
  echo "  ... waiting for SSM Online (attempt ${attempt}/40, status=${SSM_STATUS})"
  sleep 10
done

if [[ "${SSM_STATUS:-None}" != "Online" ]]; then
  echo "ERROR: EC2 instance ${EC2_ID} did not become SSM Online in time." >&2
  exit 1
fi

read -r -d '' SSM_DEPLOY_CMD <<EOF || true
set -euo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:\$PATH"
for i in \$(seq 1 48); do
  if [ -f /opt/tapri-fm/.bootstrap-done ] && [ -x /usr/local/bin/caddy ]; then
    break
  fi
  sleep 5
done
[ -f /opt/tapri-fm/.bootstrap-done ] || { echo "Bootstrap did not complete in time"; tail -n 60 /var/log/tapri-bootstrap.log || true; exit 1; }

if [ -x /usr/bin/node-20 ]; then
  alternatives --set node /usr/bin/node-20 || ln -sf /usr/bin/node-20 /etc/alternatives/node
fi
command -v pm2 >/dev/null 2>&1 || npm install -g pm2

aws s3 cp "s3://${ARTIFACTS_BUCKET}/${ARTIFACT_KEY}" /tmp/tapri-bundle.tar.gz --region "${AWS_REGION}"
rm -rf /opt/tapri-fm/backend /opt/tapri-fm/shared /opt/tapri-fm/deploy /opt/tapri-fm/frontend /opt/tapri-fm/qa /opt/tapri-fm/audio
tar -xzf /tmp/tapri-bundle.tar.gz -C /opt/tapri-fm
rm -f /tmp/tapri-bundle.tar.gz

if grep -q '^ALLOWED_ORIGINS=' /opt/tapri-fm/.env; then
  sed -i 's|^ALLOWED_ORIGINS=.*|ALLOWED_ORIGINS=${LIVE_ALLOWED_ORIGINS}|' /opt/tapri-fm/.env
else
  echo 'ALLOWED_ORIGINS=${LIVE_ALLOWED_ORIGINS}' >> /opt/tapri-fm/.env
fi

chown -R ec2-user:ec2-user /opt/tapri-fm
chmod 755 /opt/tapri-fm
chmod -R a+rX /opt/tapri-fm/audio
chmod 600 /opt/tapri-fm/.env

su - ec2-user -c "export PATH=/usr/local/bin:/usr/bin:/bin:\$PATH && cd /opt/tapri-fm && npm ci --omit=dev --ignore-scripts && (pm2 kill >/dev/null 2>&1 || true) && pm2 start ./deploy/ecosystem.config.cjs --env production && pm2 save"

cat > /etc/caddy/Caddyfile <<'CADDY_EOF'
${API_DOMAIN} {
	encode gzip zstd

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		X-Frame-Options "DENY"
		Referrer-Policy "strict-origin-when-cross-origin"
		-Server
	}

	handle_path /audio/* {
		root * /opt/tapri-fm/audio
		header Access-Control-Allow-Origin "*"
		header Cache-Control "public, max-age=3600"
		file_server
	}

	handle /health {
		header Cache-Control "no-store"
		reverse_proxy 127.0.0.1:3001 {
			header_up X-Forwarded-For {remote_host}
			header_up X-Forwarded-Proto {scheme}
			header_up X-Tapri-Origin-Secret ${ORIGIN_VERIFY_SECRET}
		}
	}

	handle {
		reverse_proxy 127.0.0.1:3001 {
			header_up X-Forwarded-For {remote_host}
			header_up X-Forwarded-Proto {scheme}
			header_up X-Tapri-Origin-Secret ${ORIGIN_VERIFY_SECRET}
		}
	}
}
CADDY_EOF
chown caddy:caddy /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

for i in \$(seq 1 15); do
  if curl -fsS http://127.0.0.1:3001/health >/dev/null; then
    echo "LOCAL_HEALTH_OK"
    curl -s http://127.0.0.1:3001/health
    exit 0
  fi
  sleep 2
done
echo "Backend failed healthcheck"
su - ec2-user -c "pm2 logs tapri-backend --lines 40 --nostream" || true
exit 1
EOF

CMD_PARAMS_JSON="$(python3 -c 'import json,sys; print(json.dumps({"commands": sys.stdin.read().splitlines()}))' <<< "${SSM_DEPLOY_CMD}")"
CMD_ID="$(aws ssm send-command \
  --region "${AWS_REGION}" \
  --instance-ids "${EC2_ID}" \
  --document-name "AWS-RunShellScript" \
  --timeout-seconds 600 \
  --parameters "${CMD_PARAMS_JSON}" \
  --query 'Command.CommandId' \
  --output text)"

aws ssm wait command-executed --region "${AWS_REGION}" --command-id "${CMD_ID}" --instance-id "${EC2_ID}" || true
CMD_STATUS="$(aws ssm get-command-invocation --region "${AWS_REGION}" --command-id "${CMD_ID}" --instance-id "${EC2_ID}" --query 'Status' --output text)"
echo "[SSM Deploy Status]: ${CMD_STATUS}"
aws ssm get-command-invocation --region "${AWS_REGION}" --command-id "${CMD_ID}" --instance-id "${EC2_ID}" --query 'StandardOutputContent' --output text
if [[ "${CMD_STATUS}" != "Success" ]]; then
  aws ssm get-command-invocation --region "${AWS_REGION}" --command-id "${CMD_ID}" --instance-id "${EC2_ID}" --query 'StandardErrorContent' --output text >&2
  exit 1
fi

echo "[6/7] Syncing audio manifest & assets to s3://${MEDIA_BUCKET}/audio/..."
S3_AUDIO_PREFIX=audio AWS_REGION="${AWS_REGION}" "${REPO_ROOT}/deploy/sync-audio-s3.sh" "${MEDIA_BUCKET}"

echo "[7/7] Building frontend for production & deploying to AWS Amplify Hosting (${AMPLIFY_URL})..."
VITE_API_URL="${API_URL}" \
VITE_WS_URL="${WS_URL}" \
VITE_MEDIA_BASE_URL="${MEDIA_URL}" \
VITE_REQUIRE_LOGIN="true" \
npm --prefix "${REPO_ROOT}" --workspace frontend run build

DIST_ZIP="${STATE_DIR}/frontend-dist.zip"
rm -f "${DIST_ZIP}"
python3 - <<PY
import os, zipfile
dist_dir = os.path.join(${REPO_ROOT@Q}, "frontend", "dist")
out_zip = ${DIST_ZIP@Q}
with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(dist_dir):
        for fn in files:
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, dist_dir)
            zf.write(full, rel)
PY

DEPLOY_JSON="$(aws amplify create-deployment --region "${AWS_REGION}" --app-id "${AMPLIFY_APP_ID}" --branch-name "${AMPLIFY_BRANCH}" --output json)"
JOB_ID="$(python3 -c 'import json,sys; print(json.loads(sys.stdin.read())["jobId"])' <<< "${DEPLOY_JSON}")"
UPLOAD_URL="$(python3 -c 'import json,sys; print(json.loads(sys.stdin.read())["zipUploadUrl"])' <<< "${DEPLOY_JSON}")"

curl -fsS -T "${DIST_ZIP}" -H "Content-Type: application/zip" "${UPLOAD_URL}"
aws amplify start-deployment --region "${AWS_REGION}" --app-id "${AMPLIFY_APP_ID}" --branch-name "${AMPLIFY_BRANCH}" --job-id "${JOB_ID}" >/dev/null

for attempt in $(seq 1 30); do
  JOB_STATUS="$(aws amplify get-job --region "${AWS_REGION}" --app-id "${AMPLIFY_APP_ID}" --branch-name "${AMPLIFY_BRANCH}" --job-id "${JOB_ID}" --query 'job.summary.status' --output text)"
  if [[ "${JOB_STATUS}" == "SUCCEED" ]]; then
    break
  fi
  if [[ "${JOB_STATUS}" == "FAILED" || "${JOB_STATUS}" == "CANCELLED" ]]; then
    echo "ERROR: Amplify deployment job ${JOB_ID} ended with status=${JOB_STATUS}" >&2
    exit 1
  fi
  sleep 4
done

echo ""
echo "=================================================="
echo "TAPRI.FM LIVE DEPLOYMENT COMPLETE"
echo "=================================================="
echo "Frontend (Amplify): ${AMPLIFY_URL}"
echo "API (HTTPS):        ${API_URL}"
echo "WebSocket (WSS):    ${WS_URL}"
echo "Media CDN:          ${MEDIA_URL}"
echo "DynamoDB Table:     ${DYNAMO_TABLE}"
echo "EC2 Instance:       ${EC2_ID}"
echo "=================================================="
