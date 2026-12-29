from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./pte_platform.db")

# Some hosts hand out "postgres://" URLs, but SQLAlchemy 1.4+ needs
# "postgresql://". Fix it here so the URL can be pasted in as-is.
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

# Name the driver explicitly (psycopg2, listed in requirements.txt) so the
# result doesn't depend on which default driver a SQLAlchemy version picks.
if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

# pool_pre_ping: test a pooled connection before using it, so a database
# that paused or dropped idle connections (Neon, Render) is reconnected
# instead of raising "SSL connection closed unexpectedly".
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True, pool_recycle=300)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
