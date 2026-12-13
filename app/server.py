"""Deployment entry point. Optional public preview with authenticated writes."""
import os
import secrets
from fastapi import Request
from fastapi.responses import Response, JSONResponse
from fastapi.security import HTTPBasic
from main import app
from db import db_cursor

password = os.environ["PANEL_PASSWORD"].encode()
if len(password) < 16:
    raise RuntimeError("PANEL_PASSWORD must contain at least 16 characters")
basic = HTTPBasic(auto_error=False)


@app.middleware("http")
async def protect(request: Request, call_next):
    path = request.url.path
    public = os.getenv("PUBLIC_DEMO") == "1"
    # Browsers request these automatically even without a link in the page.
    if public and request.method in ("GET", "HEAD") and path in (
        "/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"
    ):
        return Response(status_code=204)
    preview = public and (
        path in ("/", "/ui", "/routes", "/buses", "/trips", "/dashboard",
                 "/simulation", "/measurements", "/allocations", "/demand")
        or path.startswith(("/panel-assets/", "/routes/", "/trips/"))
    )
    if (path == "/healthz" or preview) and request.method in ("GET", "HEAD"):
        return await call_next(request)
    try:
        credentials = await basic(request)
    except Exception:
        credentials = None
    if not (credentials and credentials.username == "operator"
            and secrets.compare_digest(credentials.password.encode(), password)):
        # Guest UI actions must not open the browser's Basic Auth dialog.
        if public and request.headers.get("x-panel-view") == "guest":
            return JSONResponse({"detail": "View only. Only an operator can make changes."}, status_code=403)
        return Response(status_code=401, headers={"WWW-Authenticate": 'Basic realm="BosphoRoute"'})
    if request.method not in ("HEAD", "GET") and request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        return Response(status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.api_route("/healthz", methods=["GET", "HEAD"], include_in_schema=False)
def health():
    try:
        with db_cursor() as (_, cursor):
            cursor.execute("SELECT route_id FROM BusRoutes LIMIT 1")
            cursor.fetchone()
    except Exception:
        return Response(status_code=503)
    return Response(status_code=200)
