FROM mysql:8.4
USER root
RUN microdnf install -y python3.11 python3.11-pip && microdnf clean all
WORKDIR /app
COPY app/requirements.txt .
RUN python3.11 -m pip download --no-cache-dir --no-deps --platform any --only-binary=:all: -d /tmp/wheels mysql-connector-python==9.4.0 && python3.11 -m pip install --no-cache-dir /tmp/wheels/*.whl -r requirements.txt
COPY app/ ./
COPY sql/01_schema_ddl.sql sql/02_data_seed.sql ./sql/
COPY demo.sh ./
USER mysql
EXPOSE 10000
ENTRYPOINT ["bash", "/app/demo.sh"]
