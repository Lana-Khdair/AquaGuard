# SQLite Database Setup

## Database location
node-red/database/aquaguard.db

## Create the table
Run from the project root:
```powershell
sqlite3 node-red/database/aquaguard.db ".read node-red/database/schema.sql"
```
