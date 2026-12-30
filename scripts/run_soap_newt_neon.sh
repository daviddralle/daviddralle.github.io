#!/bin/bash
# Daily SOAP availability and selected meteorology and soil moisture. Run only on the Raspberry Pi.
set -euo pipefail
site_repo=/home/daviddralle/daviddralle.github.io
exec 9>/home/daviddralle/.local/state/hydroeco-automation.lock
/usr/bin/flock -w 600 9
cd "$site_repo"
git pull --ff-only origin master
# Preserve/publish last-good data with an explicit check_failed state on outage.
update_status=0
/usr/bin/python3 scripts/update_soap_newt_neon.py --observations-enabled || update_status=$?
/usr/bin/python3 scripts/update_soap_newt_observations.py || update_status=$?
/usr/bin/python3 scripts/update_soap_newt_runoff.py || update_status=$?
/usr/bin/python3 scripts/update_soap_newt_gages.py || update_status=$?
/usr/bin/python3 scripts/update_soap_newt_soil.py || update_status=$?
paths=(field-sites/soap-newt/dashboard/data/soil field-sites/soap-newt/dashboard/data/neon.json field-sites/soap-newt/dashboard/data/neon_observations.json field-sites/soap-newt/dashboard/data/bigc_runoff.json field-sites/soap-newt/dashboard/data/local_gage_runoff.json field-sites/soap-newt/dashboard/data/gage_rating_measurements.csv field-sites/soap-newt/dashboard/data/soap_gage_daily.csv field-sites/soap-newt/dashboard/data/newt_gage_daily.csv)
git add -- "${paths[@]}"
if ! git diff --cached --quiet -- "${paths[@]}"; then
  git commit --only -m "Update Soaproot weather and runoff $(date --iso-8601=minutes)" -- "${paths[@]}"
fi
git push origin master
exit "$update_status"
