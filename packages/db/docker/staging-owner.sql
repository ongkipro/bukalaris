-- Staging only (docker-compose.staging.yml): the migration role owns the database, as in production.
ALTER DATABASE bukalaris_staging OWNER TO bukalaris_owner;
