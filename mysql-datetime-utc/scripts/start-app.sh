#!/bin/sh
set -eu
if [ "$DEFAULT_TIMEZONE" = local ]; then
  sed -i '/^    config.time_zone = "Tokyo"$/a\    config.active_record.default_timezone = :local' config/application.rb
fi
grep -n 'time_zone\|default_timezone' config/application.rb
bin/rails db:prepare
exec bin/rails server -b 0.0.0.0 -p 3000
