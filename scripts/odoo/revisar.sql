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
