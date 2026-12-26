# Runs on one server, through SSM (sh, as root). Fails if the app is not healthy afterwards.
set -e
echo "=== Deploying on $(hostname) ==="
UPDATED=""
for DIR in /home/ubuntu/GKP/backend /home/ubuntu/GharKaPaisa/backend /home/ubuntu/gharkapaisa/backend; do
  [ -f "$DIR/src/server.js" ] || continue
  echo "Updating backend at $DIR"
  cd "$DIR"
  sudo -u ubuntu git fetch origin main
  sudo -u ubuntu git reset --hard origin/main
  sudo -u ubuntu npm install --prefer-offline --no-audit || echo "WARNING: npm install failed"
  sudo -u ubuntu node src/database/migrations/migrate_bulk_sms.js || true
  sudo -u ubuntu node -e 'require("./src/database/migrations/migrate_sales_operator_claim").migrateSalesOperatorClaim().then(() => process.exit(0)).catch(() => process.exit(0))' || true
  sudo -u ubuntu node -e 'require("./src/database/migrations/migrate_attendance_environment_bypass").migrateAttendanceEnvironmentBypass().then(() => process.exit(0)).catch(() => process.exit(0))' || true
  sudo -u ubuntu node src/database/migrations/migrate_hdfc_curing_designations.js || true
  sudo -u ubuntu node src/database/migrations/migrate_application_performance_optimization.js || true
  sudo -u ubuntu node src/database/migrations/migrate_vkyc_executive_code.js || true
  sudo -u ubuntu node -e 'require("./src/database/migrations/migrate_employee_referral_code").migrateEmployeeReferralCode().then(() => process.exit(0)).catch(() => process.exit(0))' || true
  sudo -u ubuntu node src/database/migrations/migrate_deduplicate_employees.js || true
  UPDATED="$DIR"
  break
done

if [ -z "$UPDATED" ]; then
  echo "No backend on this server, nothing to do."
  exit 0
fi

# Restarts the app, or starts it if it is not running
sudo -u ubuntu pm2 startOrReload ecosystem.config.js --env production --update-env
sudo -u ubuntu pm2 save || true

i=0
while [ "$i" -lt 72 ]; do
  if curl -sf -m 5 http://127.0.0.1:5000/health; then
    echo ""
    echo "Healthy on port 5000"
    exit 0
  fi
  i=$((i + 1))
  sleep 5
done
echo "Not healthy after 6 minutes" >&2
exit 1
