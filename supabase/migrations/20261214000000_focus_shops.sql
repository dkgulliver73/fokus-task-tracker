create schema focus_shops_private;
revoke all on schema focus_shops_private from public, anon, authenticated;
grant usage on schema focus_shops_private to authenticated;

create table focus_shops_private.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  address text not null check (length(btrim(address)) between 1 and 250),
  ip inet not null check (masklen(ip) = case family(ip) when 4 then 32 else 128 end),
  secret_id uuid unique not null references vault.secrets(id),
  revision integer not null default 1,
  created_at timestamptz not null default now()
);
create index shops_owner_idx on focus_shops_private.shops(owner_id,created_at);
alter table focus_shops_private.shops enable row level security;
revoke all on focus_shops_private.shops from public, anon, authenticated;

create function focus_shops_private.cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id=old.secret_id;
  return old;
end $$;
revoke all on function focus_shops_private.cleanup() from public, anon, authenticated;
create trigger shops_cleanup after delete on focus_shops_private.shops
for each row execute function focus_shops_private.cleanup();

create function focus_shops_private.run(op text, shop uuid, rev integer, addr text, ip_text text, pw text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_uid uuid := auth.uid();
  sid uuid;
  result jsonb;
begin
  if owner_uid is null or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise insufficient_privilege;
  end if;
  if op='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'address',s.address,'ip',host(s.ip),'revision',s.revision)
      order by s.created_at desc,s.id),'[]'::jsonb) into result
      from focus_shops_private.shops s where s.owner_id=owner_uid;
    return result;
  end if;
  if pw is not null and length(pw) not between 1 and 2048 then raise exception 'invalid password length'; end if;
  if op='create' then
    if pw is null then raise exception 'password required'; end if;
    insert into focus_shops_private.shops(owner_id,address,ip,secret_id)
    values(owner_uid,btrim(addr),ip_text::inet,vault.create_secret(pw)) returning id into shop;
    return to_jsonb(shop);
  end if;
  select s.secret_id into sid from focus_shops_private.shops s
    where s.id=shop and s.owner_id=owner_uid and s.revision=rev for update;
  if not found then raise exception 'shop unavailable'; end if;
  case op
    when 'password' then
      select to_jsonb(v.decrypted_secret) into strict result from vault.decrypted_secrets v where v.id=sid;
      return result;
    when 'update' then
      if pw is not null then perform vault.update_secret(sid,pw); end if;
      update focus_shops_private.shops set address=btrim(addr), ip=ip_text::inet,revision=revision+1 where id=shop;
    when 'delete' then
      delete from focus_shops_private.shops where id=shop;
    else raise exception 'unknown operation';
  end case;
  return to_jsonb(shop);
end $$;
revoke all on function focus_shops_private.run from public, anon, authenticated;
grant execute on function focus_shops_private.run to authenticated;

create function public.focus_shops(op text, shop uuid default null, rev integer default null,
  addr text default null, ip_text text default null, pw text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select focus_shops_private.run(op,shop,rev,addr,ip_text,pw)
$$;
revoke all on function public.focus_shops from public, anon, authenticated;
grant execute on function public.focus_shops to authenticated;
