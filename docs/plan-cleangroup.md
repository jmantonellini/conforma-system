# Plan: Cleangroup on the shared ERP

Goal: move Cleangroup S.R.L (cleaning services) off its Odoo 18 into this ERP as **another company**, without turning the ERP into an Odoo copy. Conforma (steel manufacturing) and future clients must get the same improvements, or not see them at all.

This replaces `docs/plan-insumos-entregas.md`. That plan was written before looking at Odoo, and its steps 1–4 are included and adjusted below.

---

## Principles

1. **Build only what a paying client uses.** Nothing goes in "just in case".
2. **Generalize on the second client, not the first.** Cleangroup-only behavior stays simple until a third company needs a variant of it.
3. **Turn whole modules on or off per company.** This already exists: `empresas.modulos` plus `MODULOS_CONTRATABLES` in `configuracion/modulos.ts`. New features are a new module or part of an existing one, never per-field settings.
4. **No custom-field or workflow builder.** Each document has one fixed set of states.
5. **Invisible when unused.** A company with one depósito and no min/max must see exactly today's screens.

## What Cleangroup uses

Cleangroup buys supplies, stores them in four depósitos and delivers them to client sites. It manufactures nothing, but what it delivers is of two kinds:

- **Consumo:** supplies its own staff uses to clean. Included in the client's service budget, never invoiced.
- **Venta:** consumables left for the client (toilet paper, hand towels, soap). Invoiced separately.

Both live in **one catalog, insumos**: they share suppliers, presentaciones, depósitos and restocking, and the same item can be consumo in one delivery and venta in another. Productos stays off.

| Module                                                       | Cleangroup                    | Conforma |
| ------------------------------------------------------------ | ----------------------------- | -------- |
| insumos (with the groundwork below)                          | yes                           | yes      |
| compras                                                      | yes                           | yes      |
| finanzas                                                     | yes, for sales invoices (B2b) | yes      |
| entregas (new)                                               | yes                           | no       |
| personal (base, new)                                         | yes                           | yes      |
| productos, stock, fabricacion, cotizaciones, pedidos, envios | no                            | yes      |

### Conforma-specific features (done)

Exhaust and vehicle features are now their own switchable module, `autopartes` (requires `productos`). Migration `0046` turns it on for every company that already had productos, so Conforma sees no change. With it off:

- Products hide vehicle, brand/model, years, use type, competition category and part type (list, filters, detail, create, quick create).
- "Escapes fabricados" reads "Unidades fabricadas".

The columns stay in `productos`; they're simply empty for other companies.

Shared modules still link to vertical ones (`movimientos_insumos.orden_fabricacion_id`, `ordenes_compra.pedido_id`, `facturas.pedido_id`). Those links are optional, and permission checks hide them when the module is off, so they stay.

## What Odoo has (read on 2026-12-21)

- Odoo 18 Community in Docker on the `cleangroup-odoo` droplet, DB `cleangroup_prod`, custom addon `cleangroup_operations` (repo `jmantonellini/cleangroup-system`).
- 4 Odoo companies, each with one warehouse: CLEANGROUP S.R.L (WH), Sede Córdoba (CBA), Sede Tucumán (NOA), Sede Venado Tuerto (VTO).
- 202 product templates / 257 variants. 184 templates have a single variant. 55 brands (OCA `product_brand`). 11 attributes: Talle, Contenido, Color, Material, Calidad, Medida, Cantidad, Pack, and a MARCA attribute that duplicates brands. Units: Unidad (149), lt (52), cm (1).
- 60 min/max rules (`stock.warehouse.orderpoint`), 765 quants, 16,854 stock moves, 7 purchase orders.
- 6 substitution groups (2 interchangeable products each, with their own min/max per warehouse). 1,255 of 9,770 order lines are ordered by group.
- 371 client sites (`cleangroup.location`): 368 belong to a client contact, each is supplied by one warehouse (206 CBA, 164 VTO, 1 NOA), with address and coordinates.
- 905 supply orders since 2026-09-28, 10 supervisors. About 886 have signatures and 295 have a delivery photo (≈104 MB of files).
- 63 employees, 13 departments, 6 job titles. Extra fields: zona, horas semanales, convenio, categoría, fecha de ingreso, fecha de reclutamiento, fecha y motivo de baja, notas. 13 weekday schedule rows per site.
- Sales and invoicing installed but empty: nothing to import.

---

## Part A: core groundwork (general, Conforma benefits too)

### A0. Branding and files per company (groundwork done)

Done:

- **Logo per company.** Uploaded in Configuración > Datos de la empresa, kept in file storage, shown in the header and every PDF. A company without a logo shows its razón social. Conforma keeps the bundled logo (`incluido/conforma.png`) until another one is uploaded. The key lives in the existing `empresas.logo_url` column (`logo_key` in code).
- **Keys** `e{empresa_id}/{entidad}/{id}-{uuid}.{ext}` for every new file (`archivos-claves.ts`).
- **Thumbnails** of 480 px next to the original (`….mini.webp`). Lists, grids and covers only load those. Photos from before are not migrated: the first view creates the thumbnail and sets `adjuntos.miniatura`.
- **Sizes.** Reception and dispatch photos are stored at 1600 px. The rest stay at 2400 px because they can become planos, which are printed.
- **Signed links.** After the permission check the app answers 302 to a Spaces URL valid for up to 2 hours, the same URL within each hour so the browser caches it. Files that are still only on the server's disk (old quotes) keep going through the app.
- **Usage** per company in Configuración > Datos de la empresa. Files shared by several records count once. Thumbnails, insumo photos and logos aren't counted.

Left for when something needs it:

- Storage quota per plan: with the second paying client.
- Moving the existing files to the `e1/` prefix: only needed to export or delete Conforma's files as a unit.

Each step is its own commit, migration and deploy. Steps are ordered because each one uses the previous.

### A1. Depósitos de insumos (done)

**Today:** insumo stock is one number per insumo: the sum of `movimientos_insumos` (`inventario.server.ts`). There's no location.

**Change:**

- New table `depositos`: `nombre`, `codigo`, `direccion`, `predeterminado`, `activo`. Unique `(empresa_id, codigo)`, and exactly one predeterminado per company.
- `movimientos_insumos.deposito_id`. The migration creates one "Depósito" per company and assigns every existing movement to it, then makes the column `NOT NULL`.
- New tipo `transferencia`: two linked movements (salida in origin, entrada in destination) sharing a `transferencia_id`, created together in one transaction.
- Stock becomes per `(insumo, depósito)`. The insumo list shows the total, with a per-depósito breakdown in the detail.
- Compras: the reception picks the depósito (default: the predeterminado), so `ordenes_compra` needs no new column.
- Fabricación consumption uses the default depósito, so Conforma's flow doesn't change.
- With a single active depósito, every selector is hidden.
- Depósitos are managed in Configuración > Depósitos. A company without one gets "Depósito central" created on first use.

**Not unified with `ubicaciones_stock`** (stock of finished products, with distributors). Merging both stocks is a bigger change with no client asking for it now.

**Conforma benefit:** a second warehouse or a workshop store later, at no extra cost.

### A2. Presentaciones (buy by package, use by unit) (done)

- `insumo_presentaciones`: `insumo_id`, `nombre` ("Caja x 100", "Bidón 5 L"), `factor`, `activo`. Managed on the insumo page. One used in a purchase can't be deleted, only deactivated.
- Stock and `costo_unitario` always stay in the base unit. Purchase lines store `presentacion_id`, a copied `factor`, and quantity and price per package. They convert once, on reception. Saving an order takes the current factor. After that, changing the factor doesn't alter it.
- Direct stock entry converts on save and keeps the package in the movement's motivo ("3 × Caja x 100").
- The selector appears only for insumos that have presentaciones. A new purchase line starts with the last presentación used.
- Purchases in pesos are converted to dollars with the exchange rate of the reception before updating insumo costs, and the insumo's freight is applied.
- Delivery lines get `presentacion_id` and `factor` with B2.

### A3. Several suppliers per insumo (done)

- `insumo_proveedores`: `insumo_id`, `proveedor_id`, `codigo_proveedor`, `presentacion_id`, `ultimo_precio` (per base unit), `moneda`, `ultima_compra`, `preferido`. At most one preferred supplier per insumo. Managed on the insumo page.
- Receiving a purchase creates or updates the supplier's row. A reception dated before the last purchase doesn't overwrite it.
- Compras lists the chosen supplier's insumos first, also searches by that supplier's code, and suggests its code, presentación and last price.
- `insumos.proveedor_id` was copied to rows with `preferido = true` and is no longer read or written. **Pending:** drop the column in a later release, since migrations run while the previous version is still serving.

### A4. Marca y variante (done)

Every brand/size combination is **its own insumo**, with its own code, stock and cost. Odoo confirms it: 184 of 202 products have no variants at all.

- `insumos.marca` (text with autocomplete) and `insumos.variante` (free text: "Talle M", "5 L", "60×90"). Both optional.
- `nombreInsumo` in `db/schema/insumos.ts` builds the display name `nombre · marca · variante` in SQL. Every list, picker, purchase order and report uses it. Only the insumo form and the Excel use the bare `nombre`.
- The list has marca and variante filters, hidden until some insumo has one.
- Searching an insumo matches every word in any order across code, name, marca and variante.
- "Duplicar como variante" copies the data, the preferred supplier and the active presentaciones. Code, marca and variante start empty, stock starts at zero, and the photo isn't copied.
- Creating or importing with a marca that already exists in another capitalization uses the existing one. Editing an insumo keeps what was typed.
- The Excel exports and imports both columns. An empty cell clears the value. A file without the column leaves the saved value as it is.

### A5. Reposición: mínimo/máximo and grupos (done)

- `grupos_reposicion` (`nombre`, `unidad_id`) and `insumos.grupo_reposicion_id`: a group is a set of interchangeable insumos ("Franela", "Desinfectante en aerosol"), all measured in the same unit. The unit of an insumo can't change while it is in a group. When its last insumo leaves, the group is deleted with its rules.
- `reglas_reposicion`: `deposito_id`, exactly one of `insumo_id` or `grupo_id`, `minimo`, `maximo`, `multiplo`. Unique per depósito and target. A group's stock is the sum of its active insumos. Rules and groups are edited from the insumo's page ("Mínimo y máximo").
- "A reponer" (`/insumos/reponer`, linked from Insumos once there is a rule): rules below their mínimo, with stock, what is already on open purchase orders and the suggested quantity `maximo − stock − en camino`, rounded up to the `multiplo`. If what is on order already covers the mínimo, the rule shows as "Ya pedido" and suggests nothing.
- "Crear órdenes de compra" from the selected rows: one draft per preferred supplier, depósito and currency, in whole packages of the supplier's presentación, at its last price. A group suggests its insumo with the most recently bought preferred supplier, and another one can be chosen. Insumos without a preferred supplier can't be ordered from here.
- `ordenes_compra.deposito_id`: where the order is delivered. The reception starts with that depósito. Orders without it count towards the default depósito.
- Alert through `notificaciones` to administrators and whoever can create purchase orders, once until the stock recovers. Saving a rule that is already below its mínimo doesn't alert.
- Not done: the optional weekly summary email, because the app has no email provider yet.

**Conforma benefit:** minimum stock for raw materials and consumables, and purchases suggested from it.

---

## Part B: Cleangroup modules (new contratable modules)

### B1. Lugares (client sites, done)

- `lugares`: `nombre` (unique per client), `contacto_id` (the client), `deposito_id` (who supplies it), `direccion`, `localidad`, `provincia`, optional `latitud`/`longitud`, `observaciones`, `activo`. A site, branch, building or job site are all the same thing.
- `lugar_responsables`: `lugar_id`, `usuario_id`. The supervisors of a site.
- "Lugares" (`/entregas/lugares`): list with search and filters by state, depósito and supervisor, and a link to the map.
- New contratable module `entregas`, which needs `insumos`. Only new companies get it by default: existing ones turn it on in Plataforma.
- A depósito that supplies active sites can't be deactivated, and one with any site can't be deleted.

### B2. Órdenes de entrega (done)

Odoo's flow, which they already use daily:

| State          | Meaning                                 | Stock                                           |
| -------------- | --------------------------------------- | ----------------------------------------------- |
| `por_preparar` | Created by a supervisor or the depósito | none                                            |
| `preparada`    | Depósito prepared it                    | none                                            |
| `en_vehiculo`  | Loaded for delivery                     | what was prepared is subtracted                 |
| `entregada`    | Received, with the receiver's name      | what wasn't delivered goes back to the depósito |
| `anulada`      | Cancelled                               | everything that was subtracted goes back        |

A `preparada` order can also be delivered directly, for pickups at the depósito: only what was delivered is subtracted.

Done:

- `ordenes_entrega` and `orden_entrega_lineas`, with `cantidad`, `cantidad_preparada` and `cantidad_entregada` per line, and `movimientos_insumos.orden_entrega_id`. The depósito comes from the lugar and the office can change it. `orden_compra_cliente` holds the OC number big clients send.
- **Shortage check** when preparing and when stock leaves: it lists everything missing.
- **Replacements.** Instead of generic group lines, the supervisor orders a concrete insumo and the depósito swaps it for another one of its replenishment group when preparing. The order remembers what was asked for.
- **Diluted products** are a presentación with a factor below 1: "Bidón 5 L al 10 %" of a concentrate in litres has factor 0.5. No derived products like in Odoo, and one stock to count.
- **Notes** show as a "Notas" badge in the list, with the text on hover, and there is a "Con notas" filter. They appear at the top of the order and while preparing it.
- **Remito PDF**, internal and non-fiscal. It prints the delivered quantity, or the prepared or ordered one before that.
- **Permissions:** `entregas` has two extra actions. Without `todos` or `preparar`, a user only sees and loads orders of the lugares where they are supervisor. `preparar` prepares, loads and delivers. Managing lugares needs `todos`.
- Whoever moves stock needs an employee linked to their user.

**Reparto (`/reparto`), delivery on the tablet without signal:**

- Lists the `preparada` and `en_vehiculo` orders of the user's lugares. Each delivery takes who received it, the quantities, their signature, an optional signature of who delivers and up to 4 photos. It needs a signature or a photo. The dialog in the order asks for the same data, but nothing beyond the name is required.
- It lives outside the `(app)` layout because it can't depend on server data. A service worker with scope `/reparto` keeps that screen and the app's files on the device. The rest of the system never goes through it, and it is only installed by opening Reparto.
- Every delivery is first saved in the device (IndexedDB) and then sent. It retries on opening the screen, when the signal returns and every minute. There is no sending with the screen closed: Safari doesn't support it.
- `ordenes_entrega.entrega_clave` identifies each delivery, so sending it twice registers it once. The delivery time is the device's, within possible limits.
- What the system rejects (for example, the order was cancelled) stays on the device with the reason, to retry or discard. A delivery is only sent with the session of the user who made it.
- Signatures and photos are `adjuntos` of the order: they print on the remito, only people who can see the order can open them, and they can't be edited or deleted.
- The format of the delivery request has to stay compatible: a tablet can send deliveries saved with an older version.

**Consumption report and monthly limit:**

- Reportes, "Consumo por lugar": delivered quantity and cost by client, lugar, insumo and both, compared with the previous period, with filters and Excel. Only orders in `entregada` count, by delivery date.
- `orden_entrega_lineas.costo_unitario` keeps the insumo's cost (USD, base unit) on the day of the delivery, so a price increase doesn't change past months. Lines without it use the current cost.
- `lugares.tope_mensual` (USD, optional). Usage is what was delivered in the month plus all open orders. It warns from 80% while the order is being written, in the order, in Lugares and in the report, and the notification to the depósito says when an order goes over. It never blocks.
- Amounts need the `importes` permission (insumos in Entregas, reportes in the report). Everyone else sees only the percentage.
- In "Consumo de insumos", what comes back from a delivery is no longer counted as consumption or as stock received.

### B2b. Venta de consumibles

Odoo doesn't record which deliveries are sales, so today someone has to work that out outside the system. Items sold: papel, desodorantes y aromatizadores, jabón, pilas.

How they work (answered 2026-12-29): the supervisor orders what the client asked for. Each order is quoted, although some clients are just given the price, which goes up over time. Most clients are invoiced once a month and some on each delivery. Some want it on the service invoice and some apart. Telecom has the consumables included.

Most clients get a single invoice for all their sites. The exceptions: Telecom and Naranja are split by OC number (Telecom, for example, separates Córdoba from the interior) and the invoice shows the OC, not the sites. Cadena 3 wants its Rosario site invoiced apart. Farmacia Líder gets one invoice whose description lists every pharmacy.

- `orden_entrega_lineas.tipo` (`consumo` or `venta`), added in this step. Consumo and venta are always shown apart in the reports.
- `insumos.se_vende`: makes a line start as `venta`. There is no price list.
- **Price per order:** the office sets the unit price of each venta line. It starts from the last price charged to that client for that item, with its date, and shows the current cost and margin, so an old price is easy to notice.
- **Quote:** a "Presupuesto" PDF made from the order itself, for the clients who want one. No separate cotización to keep in sync.
- **Per client:** `facturacion` (`mensual` by default, or `por_entrega`) and `consumibles_incluidos` (Telecom: every line starts as `consumo`).
- **"Por facturar" screen:** per client, delivered venta lines not yet invoiced, with a subtotal per site. The office picks which ones go in each invoice, by client, OC number or lugar, and whether the description lists the lugares. `por_entrega` clients show up as soon as the order is delivered. It opens the existing invoice form already filled in, adding up equal items at the same price. For clients who want one invoice, the service is added there as another line.
- A missing price doesn't stop a delivery. The line shows as "sin precio" in "Por facturar" and can't be invoiced until it has one.
- `orden_entrega_lineas.factura_linea_id` prevents invoicing a line twice. A full credit note makes its lines available again.
- Only `cantidad_entregada` on orders in `entregada` is invoiced, so the signed remito backs every invoice.
- Prices are hidden from people with only `entregas.solicitar`, `preparar` or `entregar`. Invoicing uses the existing finanzas permissions.
- Report: sales, cost and margin per client.

**ARCA per company (done).** Each company loads its own certificate in Finanzas > Facturas > Conexión con ARCA.

- The app generates the private key and the CSR. The key never leaves the server: it is stored encrypted (AES-256-GCM, bound to the company) with `CLAVE_SECRETOS`, which lives only in the production `.env`. A certificate obtained elsewhere can be loaded together with its key.
- A certificate is rejected if its CUIT isn't the company's, if it is expired or from homologación, or if the key doesn't match. Asking for a renewal doesn't stop the current one.
- Conforma keeps using the one in `.env` (`ARCA_CUIT`, `ARCA_CERT`, `ARCA_PRIVATE_KEY`, `ARCA_EMPRESA_ID`) until it loads one from the screen, which then wins.
- The padrón lookup uses the server certificate for every company.
- Staging never connects: it has no `CLAVE_SECRETOS` and `arca_credenciales` isn't copied.
- Cleangroup is connected in production since 2026-12-30, with puntos de venta 5 and 6.

**Sedes (done).** Cleangroup works from Venado Tuerto and Córdoba with one CUIT, so they are sedes of the same company, not two companies: they share clients, insumos, the ARCA certificate and accounting.

- `sedes`: `nombre`, `direccion`, `punto_venta` (optional, unique per company) and `activo`. Managed in Configuración > Sedes.
- `depositos.sede_id` and `empleados.sede_id`, both optional. A user has the sede of their employee, so it is assigned only once.
- **Invoicing:** when active sedes have a punto de venta, the invoice is issued with the one of the chosen sede and prints its address. The form suggests it from the original invoice (credit notes and copies), then from the depósitos that supply the client's lugares, then from the user's sede. If nothing decides it, it has to be chosen.
- Invoices keep only `punto_venta`, which identifies the sede. Facturas can be filtered by sede.
- Without sedes everything works as before, with `empresas.punto_venta_fe`.
- **Visibility:** each user sees only their sede. Admins and roles with the `sedes.view` permission ("Todas las sedes") see all of them. Without active sedes nobody is limited. A user without a sede, in a company that has them, sees no sede data and gets a warning.
- It is enforced in the database: the request sets `app.sede_id` and the restrictive policy `limite_sede` filters depósitos, stock movements, reposición, lugares, órdenes de entrega, órdenes de compra, invoices, attachments and the sedes themselves. Numbering uses `ultimo_numero`, which counts the whole company.
- Employees and tareas are filtered in their queries (`enSedePropia`), because names still have to show in records shared between sedes. A task belongs to the sede of its creator or assignee.
- What has no sede is reserved for those who see all: the rest of Finanzas, Configuración, and cotizaciones, pedidos, fabricación, envíos and product stock. Users with a sede and the Finanzas permission get only Facturas.
- Clients, suppliers, insumos and prices are shared by the whole company.
- A delivery uses a depósito of the lugar's sede. Moving insumos between sedes is a transfer, done by someone who sees both.
- Later: a sede selector (one or all) for those who see everything, and reports by sede.
- Left for Cleangroup: create both sedes (Venado Tuerto 5, Córdoba 6) and assign depósitos and employees.

**Proposed, to confirm with Cleangroup:** a usual order per site, a saved list of items and quantities, so the supervisor adjusts it instead of starting from zero.

### B3. Personal (done)

- `empleados` has `legajo`, `fecha_nacimiento`, `departamento_id`, `puesto_id`, `jefe_id`, `zona`, `horas_semanales`, `convenio`, `categoria`, `fecha_baja`, `motivo_baja` and `notas`. `legajo` is unique per company.
- `departamentos` and `puestos`: name and active only. One in use can be turned off but not deleted.
- Base module `personal`, included in every company like Contactos, with its own permissions (view, create, edit): list with filters and Excel, employee file with documents, people in charge and history, and "Personal > Organización" for departamentos and puestos.
- **Baja:** records date and reason and hides the employee from every selector. It can also turn off the linked user, which needs permission to edit Configuración. Editing a baja corrects it.
- **Reingreso:** starts a new period. The previous dates and reason stay in the history, not in the report, because an employee has a single ingreso and baja. A baja loaded by mistake can be undone.
- **Reportes > Altas y bajas:** headcount at the end of the period, altas, bajas and turnover, by departamento and by reason. It needs permission to view Personal besides Reportes, because it shows names.
- Configuración > Empleados no longer exists: employees live only in Personal. The user of each employee is linked from the employee file. Migration `0059` gives Personal to the roles that could already see or edit Configuración.
- `fecha_ingreso` is now stored at noon in Argentina, like the other dates. Migration `0059` converts the existing ones, keeping the day the screen showed.
- No weekday schedules per site: Cleangroup confirmed they don't need them.
- Payroll, leave and attendance are out of scope.

---

## Part C: import and cut-over

- Imported in staging and production on 2026-12-31 with `scripts/importar-odoo.mjs`, run by the workflow `importar-odoo.yml` (see `docs/operacion.md`, section 9). It can run again with a newer copy: it adds what is missing, updates the orders nobody touched here and adjusts stock only while there are no own movements.
- Stock per insumo and depósito, sites, employees, insumos and delivered units match Odoo. Of 965 orders, 963 came in: the other 2 are cancelled and have no valid lines.
- Roles come from the named Odoo groups ("Creador de Órdenes de Sede" is `encargado`, "Supervisor de Sede" is `supervisor`), and `logística` from the stock manager permission. "Administrador de Ubicaciones y Horarios" is ignored alone because almost everyone has it.
- Not imported: the 7 purchase orders, employee photos, passwords and the products each sede hides from its orders (56).
- The copy has personal data of employees: making it needs the user's OK each time, and the `limpiar` mode deletes it after validation.
- Mapping:

| Odoo                                                      | ERP                                                                                                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `res_company` (4 sedes)                                   | one empresa, four `depositos`                                                                                                                                                                       |
| `product_product` + brand + attribute values              | `insumos` with `marca` and `variante` (the MARCA attribute goes to `marca`)                                                                                                                         |
| `product_category`                                        | `categorias_insumos` (keeps the tree)                                                                                                                                                               |
| `uom_uom`                                                 | `unidades_medida`                                                                                                                                                                                   |
| `product_supplierinfo`                                    | `insumo_proveedores`                                                                                                                                                                                |
| `stock_quant`                                             | opening `ajuste_entrada` per insumo and depósito                                                                                                                                                    |
| `stock_warehouse_orderpoint`, `cleangroup_substitution_*` | `reglas_reposicion`, `grupos_reposicion`                                                                                                                                                            |
| `res_partner`                                             | `contactos`                                                                                                                                                                                         |
| `cleangroup_location` + supervisors                       | `lugares`, `lugar_responsables`                                                                                                                                                                     |
| `cleangroup_supply_order(_line)`                          | historical `ordenes_entrega`, without stock movements (the opening stock already includes them). All lines as `consumo` and never listed in "Por facturar", since Odoo doesn't say which were sales |
| signatures and photos                                     | `adjuntos` (≈104 MB)                                                                                                                                                                                |
| `hr_employee`, `hr_department`, `hr_job`                  | `empleados`, `departamentos`, `puestos`                                                                                                                                                             |
| `res_users`                                               | `usuarios` with new passwords; nobody's Odoo password is migrated                                                                                                                                   |
| `purchase_order` (7)                                      | skip unless they want them                                                                                                                                                                          |

- **Cut-over (pending):** pick a date, freeze Odoo, import a fresh copy, and keep Odoo running read-only for a few months.

---

## Not included

- Merging insumo stock with product stock (`ubicaciones_stock`).
- Stock per site, or transfers to sites.
- Moving the vehicle columns out of `productos` (only when a non-vehicle client uses productos).
- Accounting for Cleangroup beyond sales invoices until they ask (Odoo's is empty).
- Payroll, attendance, leave.
- Electronic remito / COT.

## Answered by Cleangroup on 2026-12-29

- Internal remito, who orders, how consumables are priced, invoiced and grouped, which items are sold, and that they issue from ARCA with no other system (see B2 and B2b).
- Weekday delivery days aren't fixed and aren't needed.
- Odoo's products that take stock from another one were for dilutions. They are open to a better way (see B2).
- A monthly limit per site that only warns would be useful.
- Supervisors load everything from tablets.
- They need to see in the order list which orders have notes.
