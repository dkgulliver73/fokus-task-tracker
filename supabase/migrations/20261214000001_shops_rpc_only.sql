-- Direct access stays denied even if table privileges change. Only the owner-checked RPC can read or mutate rows.
create policy shops_rpc_only on focus_shops_private.shops
as restrictive for all to public using (false) with check (false);
