-- Test-only replacement for the empty platform stub. No live Vault values.
create table vault.synthetic(name text primary key, value text not null);
create or replace view vault.decrypted_secrets as select name,value as decrypted_secret from vault.synthetic;
create or replace function vault.create_secret(text,text) returns uuid language sql as $$
 insert into vault.synthetic values ($2,$1); select gen_random_uuid();
$$;
