-- Local-only service stand-ins: no secrets, external requests or scheduled jobs.
create extension if not exists pgcrypto;
create schema vault;
create view vault.decrypted_secrets as select null::text name,null::text decrypted_secret where false;
create schema net;
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 1000) returns bigint language sql as 'select 0::bigint';
create schema cron;
create table cron.job(jobid bigint,jobname text);
create function cron.schedule(text,text,text) returns bigint language sql as 'select 0::bigint';
create function cron.unschedule(bigint) returns boolean language sql as 'select true';
create schema extensions;
create function extensions.gen_random_bytes(integer) returns bytea language sql as 'select public.gen_random_bytes($1)';
create function vault.create_secret(text,text) returns uuid language sql as 'select gen_random_uuid()';
