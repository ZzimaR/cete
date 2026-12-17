"""Run model SELECT statements in isolated in-memory SQLite with bounded work."""
import json
import sqlite3
import sys

data, columns, queries = json.load(sys.stdin)
db = sqlite3.connect(':memory:')
db.execute('PRAGMA temp_store=MEMORY')
budget = 30000


def limit():
    global budget
    budget -= 1
    return budget < 0


def authorize(action, table, name, database, trigger):
    if action == sqlite3.SQLITE_SELECT:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_READ and table in data:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_FUNCTION and name in {
        'sum', 'count', 'min', 'max', 'avg', 'coalesce', 'ifnull', 'nullif',
        'round', 'abs', 'row_number', 'rank', 'dense_rank', 'first_value',
        'lag', 'lead', 'iif', 'total', 'floor', 'ceil', 'cast'
    }:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def materialize(name, rows):
    fields = columns[name]
    db.execute(f"CREATE TABLE {name} ({','.join(fields)})")
    db.executemany(f"INSERT INTO {name} VALUES ({','.join('?' for _ in fields)})", rows)
    data[name] = rows


db.set_progress_handler(limit, 1000)
for source in list(data):
    materialize(source, data[source])
for name, sql in queries.items():
    try:
        db.set_authorizer(authorize)
        cursor = db.execute(sql)
        if [c[0] for c in cursor.description] != columns[name]:
            raise ValueError('Expected columns in order: ' + ','.join(columns[name]))
        rows = cursor.fetchmany(50001)
        if len(rows) > 50000:
            raise ValueError('Too many rows')
        db.set_authorizer(lambda *args: sqlite3.SQLITE_OK)
        materialize(name, rows)
    except (sqlite3.Error, ValueError, TypeError) as error:
        print(json.dumps({'error': name + ': ' + str(error)}))
        sys.exit()
print(json.dumps({key: data[key] for key in queries}, allow_nan=False))
