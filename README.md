# BosphoRoute

FastAPI and MySQL 8.4 operations panel for Istanbul buses.

[Open the live demo](https://bosphoroute.onrender.com/ui)

## Lab 3 repository

| Path | Contents |
| --- | --- |
| [sql/01_schema_ddl.sql](sql/01_schema_ddl.sql) | Database, 8 operational tables, 4 simulation tables, 4 views, 2 procedures and 2 triggers |
| [sql/02_data_seed.sql](sql/02_data_seed.sql) | Istanbul fixture, fleet history and simulation clock |
| [sql/03_business_queries.sql](sql/03_business_queries.sql) | Nine exercises covering joins, CTEs, window functions, service levels and integrity |
| [app/](app/) | FastAPI, MySQL access, simulation, browser UI, route geometry and checks |

## Local setup with MySQL Workbench

Use MySQL 8.4, Python 3.11 and a clean instance. Run the first two scripts once, in order, as a database administrator in MySQL Workbench. Execute the entire files so the delimiter changes take effect. The first script creates bosphoroute_istanbul. The second populates it. Run 03_business_queries.sql as often as needed. Q8 shows active trips after the simulation starts.

For the local app create an account on the same server. Replace the example password with your own before executing.

```sql
CREATE USER 'panel'@'localhost' IDENTIFIED BY 'replace-with-your-own-local-password';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON bosphoroute_istanbul.* TO 'panel'@'localhost';
```

From the repository root in Bash or zsh, adjust DB_PORT to your MySQL port. Enter the account password when prompted.

```sh
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r app/requirements.txt
export DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=bosphoroute_istanbul DB_USER=panel
read -rs DB_PASSWORD
export DB_PASSWORD
python -m uvicorn main:app --app-dir app --host 127.0.0.1 --port 8091
```

Open [the local panel](http://127.0.0.1:8091/ui). Check /dashboard for 9 routes and 36 buses on the fresh fixture. Run sql/presentation.sql in Workbench against the same server to compare 59R with the map. At 60× speed select Start, pause and run sql/simulation_queries.sql.

## Deployment

Use server:app behind HTTPS. The username is operator and PANEL_PASSWORD must be a random ASCII secret of at least 16 characters. The public /healthz endpoint checks database readiness. Never commit secrets. This is a demonstration application with one shared operator account.

## Data

IETT GetRoutePinV2 provided route sections and stop coordinates. Source URLs are recorded in sql/02_data_seed.sql. The vehicle, schedule, allocation and passenger records simulate 13 December 2026. Markers identify the latest count or interpolate simulated movement between scheduled stops. The map uses OpenFreeMap, OpenMapTiles and OpenStreetMap. Vendored libraries include their licenses in app/static/.

## Temporary Render demo

Use render.yaml as a Blueprint with the free Docker web service. Render generates PANEL_PASSWORD. Anyone with the URL can read the synthetic data. Share /ui with guests. Open /ui?operator=1 to enable the browser login prompt on the first write. Creating and editing records requires the operator account. The MySQL 8.4 server uses a local Unix socket only. Every cold start, restart or redeployment creates a new temporary database and loads the Istanbul fixture. Do not enter personal or production data. No data is replicated to the development Mac.

Local container test: set PANEL_PASSWORD to a random ASCII value (at least 16 characters), build with `docker build -t bosphoroute .`, then run `docker run --rm -e PANEL_PASSWORD -p 127.0.0.1:10000:10000 bosphoroute`. Open http://127.0.0.1:10000/ui.

## Future persistent Render setup

Create the schema and import the demo once on an empty MySQL 8 server. Use render-persistent.yaml for the Python web service. Set the MySQL host, port, application username and password in Render. Add the database provider's CA certificate as the secret file mysql-ca.pem. The client verifies both the certificate and hostname. The generated PANEL_PASSWORD is available in Render's environment settings. Do not paste it into chat or commit it. Deployments never reset the database.

## Checking passenger loads

Run sql/presentation.sql with a MySQL client on the Istanbul database. The first result identifies the server and schema. The remaining results show line totals, per-trip counts and ordered stops for the selected trip. SQL NULL corresponds to a dash in the UI. Change @line to inspect another route. The map requests /routes/{route_id}/stop-flow?trip_id=... and uses vw_trip_occupancy for the selected trip. The map header shows completed trips only. Stop rankings include all measured boardings. Run python app/test_flow.py with httpx installed and the local database environment configured to compare every trip with live-occupancy.

## Fleet history

The seed includes history for all 36 original vehicles. The synthetic backfill models four Friday departures and two Saturday departures per vehicle, before the Sunday demonstration. The maintenance status describes Sunday only. Run sql/check_history.sql to inspect capacity, overlaps, passenger balances and time-of-day averages.

The fleet screen separates the most recent stop reading from mean occupancy across measured stops on that trip. History lists measured trips and links to their ordered stops. A completed trip can finish at zero even if its peak was high.

## Shared simulation

Run sql/simulation_queries.sql in the MySQL client to compare live results with the UI. In the free container the schema and seed scripts run on startup. Local and hosted databases are independent.

Start at 17:00 Istanbul time on 14 December 2026. A run ends at 22:00. At the default 60x rate one wall-clock second advances the demo by one minute. Timing uses MySQL UTC timestamps and an application worker. The worker locks SimulationClock and commits each batch of PassengerCounts, Trips statuses and hourly RouteDemand rows together. Polling clients do not create counts. SimulationEvents holds planned events derived from Friday profiles, not observed passenger records. The first trips start before 17:00 to populate the opening stops. Subsequent trips rotate active vehicles. No GPS or sensor data is used.

The /simulation GET endpoint returns the shared state. POST accepts an action of start, pause, speed or reset and optional speed (1, 10, 30, 60 or 120). On Render the operator login is required to change state. Reset removes only generated trips, their dependent counts, queued events and tagged automatic snapshots. It leaves normal records and manually requested snapshots intact. An active run uses its own trips. Enter manual counts on other trips. Restarting the free Render container recreates the entire demo database.
