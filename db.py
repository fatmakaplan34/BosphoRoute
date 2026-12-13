import os
from contextlib import contextmanager
from dotenv import load_dotenv
from fastapi import HTTPException
import mysql.connector

load_dotenv()


def get_connection():
    tls = {}
    if os.getenv("DB_SOCKET"):
        tls = dict(unix_socket=os.environ["DB_SOCKET"], ssl_disabled=True)
    elif os.getenv("DB_CA_FILE"):
        tls = dict(ssl_ca=os.environ["DB_CA_FILE"], ssl_verify_cert=True,
                   ssl_verify_identity=True)
    elif os.getenv("RENDER"):
        raise RuntimeError("Provide DB_CA_FILE for remote MySQL")
    return mysql.connector.connect(
        **tls,
        connection_timeout=8,
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "3306")),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "bosphoroute"),
        use_pure=True,
        autocommit=False,
    )


@contextmanager
def db_cursor(dictionary: bool = True):
    conn = get_connection()
    cursor = conn.cursor(dictionary=dictionary)
    try:
        yield conn, cursor
        conn.commit()
    except mysql.connector.Error as err:
        conn.rollback()
        raise translate_mysql_error(err)
    finally:
        cursor.close()
        conn.close()


def translate_mysql_error(err: mysql.connector.Error) -> HTTPException:
    code = err.errno
    if code == 1062:
        return HTTPException(
            status_code=409,
            detail="Bu kayit veya benzersiz alan zaten mevcut (MySQL Error 1062 - Unique ihlali).",
        )
    if code == 1451:
        return HTTPException(
            status_code=409,
            detail="Bu kayit baska tablolarla (sefer, sayim, aktarma vb.) iliskili oldugu icin silinemez/guncellenemez (MySQL Error 1451 - FK Restrict).",
        )
    if code == 1452:
        return HTTPException(
            status_code=400,
            detail="Referans verilen ust kayit bulunamadi (MySQL Error 1452 - FK No Referenced Row).",
        )
    return HTTPException(
        status_code=400,
        detail=f"MySQL Hatasi ({code}): {err.msg}",
    )