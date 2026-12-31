select 'columnas ' || table_name || ': ' || string_agg(column_name || ' ' || udt_name, ', ' order by ordinal_position)
from information_schema.columns
where table_schema = 'public'
	and (table_name like 'cleangroup%' or table_name in ('hr_employee', 'product_template', 'product_product', 'res_users'))
group by table_name order by table_name;
select 'filas ' || relname || ': ' || n
from (
	select c.relname, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text::int n
	from pg_class c join pg_namespace s on s.oid = c.relnamespace
	where s.nspname = 'public' and c.relkind = 'r'
		and (c.relname like 'cleangroup%' or c.relname in ('hr_employee', 'hr_department', 'hr_job', 'res_users', 'res_partner', 'product_template', 'product_product', 'stock_quant', 'purchase_order', 'stock_warehouse_orderpoint', 'product_supplierinfo', 'res_company', 'stock_warehouse'))
) t order by 1;
select 'estado de orden ' || state || ': ' || count(*) from cleangroup_supply_order group by state;
select 'grupo ' || d.module || '.' || d.name || ': ' || count(r.uid)
from ir_model_data d
left join (select gid, uid from res_groups_users_rel join res_users u on u.id = uid where u.active and not u.share) r on r.gid = d.res_id
where d.model = 'res.groups' and (d.module like 'cleangroup%' or d.name in ('group_system', 'group_hr_user', 'group_hr_manager', 'group_stock_manager', 'group_purchase_user', 'group_purchase_manager'))
group by d.module, d.name order by 1;
select 'adjuntos ' || res_model || '.' || res_field || ': ' || count(*) || ', ' || pg_size_pretty(sum(file_size))
from ir_attachment
where res_model in ('cleangroup.supply.order', 'product.template', 'product.product', 'hr.employee') and res_field in ('signature', 'supervisor_signature', 'delivery_photo', 'image_1920', 'image_variant_1920') or (res_model like 'cleangroup%' or res_model = 'hr.employee') and res_field is null
group by res_model, res_field;
select 'permisos ' || count(*) || ' usuarios: ' || combo
from (
	select u.id, concat_ws(', ',
		(select string_agg(d.name, ' ' order by d.name) from res_groups_users_rel r join ir_model_data d on d.model = 'res.groups' and d.res_id = r.gid where r.uid = u.id and (d.module like 'cleangroup%' or d.name in ('group_system', 'group_hr_user', 'group_stock_manager', 'group_purchase_user', 'group_purchase_manager'))),
		'puesto ' || coalesce((select j.name ->> 'es_AR' from hr_employee e join hr_job j on j.id = e.job_id where e.user_id = u.id limit 1), (select j.name ->> 'en_US' from hr_employee e join hr_job j on j.id = e.job_id where e.user_id = u.id limit 1), 'ninguno'),
		case when exists (select 1 from cleangroup_location_supervisor_rel s where s.user_id = u.id) then 'con lugares' end,
		case when exists (select 1 from cleangroup_supply_order o where o.supervisor_id = u.id) then 'supervisa órdenes' end,
		case when exists (select 1 from cleangroup_supply_order o where o.create_uid = u.id) then 'crea órdenes' end,
		'sedes autorizadas ' || (select count(*) from cleangroup_user_authorized_warehouse_rel a where a.user_id = u.id),
		'compañía ' || u.company_id) combo
	from res_users u where u.active and not u.share
) t group by combo order by combo;
select 'renglones ' || count(*) || ': ' || forma
from (
	select concat_ws(', ', o.state,
		case when l.product_id is null then 'sin producto' end,
		case when l.stock_product_id is null then 'sin producto de stock' when l.stock_product_id <> l.product_id then 'otro producto de stock' end,
		case when l.substitution_group_id is not null then 'con grupo' end,
		case when p.substitution_group_id = l.substitution_group_id then 'producto del grupo' end,
		case when s.substitution_group_id = l.substitution_group_id then 'stock del grupo' end,
		case when l.stock_quantity is null then 'stock vacío' when l.stock_quantity = 0 then 'stock cero' when l.stock_quantity <> l.quantity then 'stock distinto' end,
		case when l.group_quantity <> 0 then case when l.group_quantity = l.quantity then 'grupo igual' else 'grupo distinto' end end,
		case when l.requested_quantity <> l.quantity then 'pedido distinto' end,
		case when coalesce(l.quantity, 0) <= 0 then 'cantidad cero' end) forma
	from cleangroup_supply_order_line l join cleangroup_supply_order o on o.id = l.order_id
	left join product_product p on p.id = l.product_id left join product_product s on s.id = l.stock_product_id
) t group by forma order by forma;
