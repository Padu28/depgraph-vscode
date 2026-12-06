import sqlite3
from . import models  # circular: db <-> models

session = None
