# BosphoRoute

FastAPI and MySQL 8.4 operations panel for Istanbul buses.

## Local development

Install the pinned dependencies from requirements.txt in a Python 3.11 virtual environment. Load istanbul_schema.sql and then istanbul_demo.sql once on a new MySQL server. The schema is bosphoroute_istanbul. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD for a dedicated application account. Run `python -m uvicorn main:app --host 127.0.0.1` and open /ui.

## Deployment

Use server:app behind HTTPS. The username is operator and PANEL_PASSWORD must be a random ASCII secret of at least 16 characters. The public /healthz endpoint checks database readiness. Never commit secrets. This is a demonstration application with one shared operator account.

## Data

IETT GetRoutePinV2 provided route sections and stop coordinates. Source URLs are recorded in istanbul_demo.sql. The vehicle, schedule, allocation and passenger records simulate 13 December 2026. Vehicle markers represent the most recent count, not GPS. The map uses OpenFreeMap, OpenMapTiles and OpenStreetMap. Vendored libraries include their licenses in static/.

## Render setup

Create the schema and import the demo once on an empty MySQL 8 server. Use render.yaml for the free web service. Set the MySQL host, port, application username and password in Render. Add the database provider's CA certificate as the secret file mysql-ca.pem. The client verifies both the certificate and hostname. The generated PANEL_PASSWORD is available in Render's environment settings. Do not paste it into chat or commit it. Deployments never reset the database.
