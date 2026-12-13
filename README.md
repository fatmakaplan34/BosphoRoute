# BosphoRoute

FastAPI and MySQL 8.4 operations panel for Istanbul buses.

## Local development

Install the pinned dependencies from requirements.txt in a Python 3.11 virtual environment. Load istanbul_schema.sql, istanbul_demo.sql, fleet_history.sql and simulation.sql in order once on a new MySQL server. The schema is bosphoroute_istanbul. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD for a dedicated application account. Run `python -m uvicorn main:app --host 127.0.0.1` and open /ui.

## Deployment

Use server:app behind HTTPS. The username is operator and PANEL_PASSWORD must be a random ASCII secret of at least 16 characters. The public /healthz endpoint checks database readiness. Never commit secrets. This is a demonstration application with one shared operator account.

## Data

IETT GetRoutePinV2 provided route sections and stop coordinates. Source URLs are recorded in istanbul_demo.sql. The vehicle, schedule, allocation and passenger records simulate 13 December 2026. Vehicle markers represent the most recent count, not GPS. The map uses OpenFreeMap, OpenMapTiles and OpenStreetMap. Vendored libraries include their licenses in static/.

## Temporary Render demo

Use render.yaml as a Blueprint with the free Docker web service. Render generates PANEL_PASSWORD. Anyone with the URL can read the synthetic data. Share /ui with guests. Open /ui?operator=1 to enable the browser login prompt on the first write. Creating and editing records requires the operator account. The MySQL 8.4 server uses a local Unix socket only. Every cold start, restart or redeployment creates a new temporary database and loads the Istanbul fixture. Do not enter personal or production data. No data is replicated to the development Mac.

Local container test: set PANEL_PASSWORD to a random ASCII value (at least 16 characters), build with `docker build -t bosphoroute .`, then run `docker run --rm -e PANEL_PASSWORD -p 127.0.0.1:10000:10000 bosphoroute`. Open http://127.0.0.1:10000/ui.

## Future persistent Render setup

Create the schema and import the demo once on an empty MySQL 8 server. Use render-persistent.yaml for the Python web service. Set the MySQL host, port, application username and password in Render. Add the database provider's CA certificate as the secret file mysql-ca.pem. The client verifies both the certificate and hostname. The generated PANEL_PASSWORD is available in Render's environment settings. Do not paste it into chat or commit it. Deployments never reset the database.

## Checking passenger loads

Run presentation.sql with a MySQL client on the Istanbul database. The first result identifies the server and schema. The remaining results show line totals, per-trip counts and ordered stops for the selected trip. SQL NULL corresponds to a dash in the UI. Change @line to inspect another route. The map requests /routes/{route_id}/stop-flow?trip_id=... and uses vw_trip_occupancy for the selected trip. The map header shows completed trips only. Stop rankings include all measured boardings. Run python test_flow.py with httpx installed and the local database environment configured to compare every trip with live-occupancy.

## Fleet history

After loading istanbul_demo.sql, run fleet_history.sql for the original 36 vehicles. Docker runs both automatically. The synthetic backfill models four Friday departures and two Saturday departures per vehicle, before the Sunday demonstration. The maintenance status describes Sunday only. Run check_history.sql to inspect capacity, overlaps, passenger balances and time-of-day averages.

The fleet screen separates the most recent stop reading from mean occupancy across measured stops on that trip. Geçmiş lists measured trips and links to their ordered stops. A completed trip can finish at zero even if its peak was high.

## Shared simulation

Apply simulation.sql once to an existing Istanbul installation after fleet_history.sql. Run simulation_queries.sql in the MySQL client to compare live results with the UI. In the free container all four scripts run on startup. Local and hosted databases are independent.

Start at 17:00 Istanbul time on 14 December 2026. A run ends at 22:00. At the default 60x rate one wall-clock second advances the demo by one minute. Timing uses MySQL UTC timestamps and an application worker. The worker locks SimulationClock and commits each batch of PassengerCounts, Trips statuses and hourly RouteDemand rows together. Polling clients do not create counts. SimulationEvents holds planned events derived from Friday profiles, not observed passenger records. The first trips start before 17:00 to populate the opening stops. Subsequent trips rotate active vehicles. No GPS or sensor data is used.

The /simulation GET endpoint returns the shared state. POST accepts an action of start, pause, speed or reset and optional speed (1, 10, 30, 60 or 120). On Render the operator login is required to change state. Reset removes only generated trips, their dependent counts, queued events and tagged automatic snapshots. It leaves normal records and manually requested snapshots intact. An active run uses its own trips. Enter manual counts on other trips. Restarting the free Render container recreates the entire demo database.
