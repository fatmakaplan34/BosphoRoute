# BosphoRoute

FastAPI and MySQL 8.4 operations panel for Istanbul buses.

## Local development

Install the pinned dependencies from requirements.txt in a Python 3.11 virtual environment. Load istanbul_schema.sql and then istanbul_demo.sql once on a new MySQL server. The schema is bosphoroute_istanbul. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD for a dedicated application account. Run `python -m uvicorn main:app --host 127.0.0.1` and open /ui.

## Deployment

Use server:app behind HTTPS. The username is operator and PANEL_PASSWORD must be a random ASCII secret of at least 16 characters. The public /healthz endpoint checks database readiness. Never commit secrets. This is a demonstration application with one shared operator account.

## Data

IETT GetRoutePinV2 provided route sections and stop coordinates. Source URLs are recorded in istanbul_demo.sql. The vehicle, schedule, allocation and passenger records simulate 13 December 2026. Vehicle markers represent the most recent count, not GPS. The map uses OpenFreeMap, OpenMapTiles and OpenStreetMap. Vendored libraries include their licenses in static/.

## Temporary Render demo

Use render.yaml as a Blueprint with the free Docker web service. Render generates PANEL_PASSWORD. Anyone with the URL can read the synthetic data. Creating and editing records requires the operator account. The MySQL 8.4 server uses a local Unix socket only. Every cold start, restart or redeployment creates a new temporary database and loads the Istanbul fixture. Do not enter personal or production data. No data is replicated to the development Mac.

Local container test: set PANEL_PASSWORD to a random ASCII value (at least 16 characters), build with `docker build -t bosphoroute .`, then run `docker run --rm -e PANEL_PASSWORD -p 127.0.0.1:10000:10000 bosphoroute`. Open http://127.0.0.1:10000/ui.

## Future persistent Render setup

Create the schema and import the demo once on an empty MySQL 8 server. Use render-persistent.yaml for the Python web service. Set the MySQL host, port, application username and password in Render. Add the database provider's CA certificate as the secret file mysql-ca.pem. The client verifies both the certificate and hostname. The generated PANEL_PASSWORD is available in Render's environment settings. Do not paste it into chat or commit it. Deployments never reset the database.

## Checking passenger loads

Run presentation.sql with a MySQL client on the Istanbul database. The first result identifies the server and schema. The remaining results show line totals, per-trip counts and ordered stops for the selected trip. SQL NULL corresponds to a dash in the UI. Change @line to inspect another route. The map requests /routes/{route_id}/stop-flow?trip_id=... and uses vw_trip_occupancy for the selected trip. Route totals continue to include every measured trip. Run python test_flow.py with httpx installed and the local database environment configured to compare every trip with live-occupancy.

## Fleet history

After loading istanbul_demo.sql, run fleet_history.sql for the original 36 vehicles. Docker runs both automatically. The synthetic backfill models four Friday departures and two Saturday departures per vehicle, before the Sunday demonstration. The maintenance status describes Sunday only. Run check_history.sql to inspect capacity, overlaps, passenger balances and time-of-day averages.

The fleet screen separates the most recent stop reading from mean occupancy across measured stops on that trip. Geçmiş lists measured trips and links to their ordered stops. A completed trip can finish at zero even if its peak was high.
