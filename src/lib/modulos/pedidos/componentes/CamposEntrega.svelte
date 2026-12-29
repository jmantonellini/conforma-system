<script lang="ts">
	import { FormSelect, FormTexto } from '#lib/ui/index.ts';
	import { provincias } from '#lib/ui/direcciones.ts';
	import {
		ENTREGA_VACIA,
		ETIQUETA_MODALIDAD,
		MODALIDADES_ENTREGA,
		retiraEnFabrica,
		type DatosEntrega
	} from '#lib/modulos/ventas/trabajo.ts';
	import SelectTransportista from './SelectTransportista.svelte';

	type Atributos<T extends string> = { as: (tipo: T, inicial: never) => Record<string, unknown> };
	type Campo<T extends string> = Atributos<T> & {
		set: (valor: never) => void;
		value: () => unknown;
	};
	type Texto = Campo<'text'>;

	let {
		prefijo,
		campos,
		inicial = ENTREGA_VACIA,
		disabled = false
	}: {
		prefijo: string;
		campos: {
			transportista: Campo<'select'>;
			modalidad: Campo<'select'>;
			direccion: Texto;
			localidad: Texto;
			provincia: Campo<'select'>;
			codigo_postal: Texto;
			recibe: Texto;
			telefono: Texto;
			indicaciones: Texto;
			consumidor_final: Atributos<'checkbox'>;
		};
		inicial?: DatosEntrega;
		disabled?: boolean;
	} = $props();

	const texto = (campo: Texto, valor: string | null) => campo.as('text', (valor ?? '') as never);
	const seleccion = (campo: Campo<'select'>, valor: string | null) =>
		campo.as('select', (valor ?? '') as never);

	const valor = (campo: { value: () => unknown }, respaldo: string | null) =>
		String(campo.value() ?? respaldo ?? '');
	const retira = $derived(
		retiraEnFabrica({ transportista: valor(campos.transportista, inicial.transportista) })
	);
	const modalidad = $derived(valor(campos.modalidad, inicial.modalidad));
	const id = (nombre: string) => `${prefijo}-${nombre}`;
</script>

<div class="@container">
	<div class="grid gap-4 @md:grid-cols-2">
		<SelectTransportista
			id={id('transportista')}
			campo={campos.transportista as never}
			inicial={inicial.transportista ?? ''}
			{disabled}
		/>
		{#if !retira}
			<FormSelect
				id={id('modalidad')}
				label="Entrega en"
				{disabled}
				campo={seleccion(campos.modalidad, inicial.modalidad)}
				vacia="Sin definir"
				opciones={MODALIDADES_ENTREGA}
				etiquetas={ETIQUETA_MODALIDAD}
			/>
			<FormTexto
				id={id('direccion')}
				label={modalidad === 'domicilio' ? 'Dirección de entrega' : 'Sucursal o dirección'}
				contenedor="@md:col-span-2"
				placeholder={modalidad === 'domicilio'
					? 'Calle, número, piso'
					: 'Opcional: qué sucursal, si hay más de una en la localidad'}
				{disabled}
				campo={texto(campos.direccion, inicial.direccion)}
			/>
			<div class="grid gap-4 @md:col-span-2 @md:grid-cols-[2fr_2fr_1fr]">
				<FormTexto
					id={id('localidad')}
					label="Localidad"
					{disabled}
					campo={texto(campos.localidad, inicial.localidad)}
				/>
				<FormSelect
					id={id('provincia')}
					label="Provincia"
					{disabled}
					campo={seleccion(campos.provincia, inicial.provincia)}
					vacia="Elegí la provincia"
				>
					{#if inicial.provincia && !(provincias as readonly string[]).includes(inicial.provincia)}
						<option value={inicial.provincia}>{inicial.provincia}</option>
					{/if}
					{#each provincias as provincia (provincia)}
						<option value={provincia}>{provincia}</option>
					{/each}
				</FormSelect>
				<FormTexto
					id={id('codigo_postal')}
					label="CP"
					inputmode="numeric"
					{disabled}
					campo={texto(campos.codigo_postal, inicial.codigo_postal)}
				/>
			</div>
		{/if}
		<FormTexto
			id={id('recibe')}
			label="Quién recibe"
			placeholder="Nombre y DNI"
			{disabled}
			campo={texto(campos.recibe, inicial.recibe)}
		/>
		<FormTexto
			id={id('telefono')}
			label="Teléfono de quien recibe"
			inputmode="tel"
			{disabled}
			campo={texto(campos.telefono, inicial.telefono)}
		/>
		<FormTexto
			id={id('indicaciones')}
			label="Indicaciones para el envío"
			ayuda="Lo que el que despacha tiene que saber: horarios, avisar antes, embalaje, valor a declarar."
			contenedor="@md:col-span-2"
			rows={2}
			{disabled}
			campo={texto(campos.indicaciones, inicial.indicaciones)}
		/>
		<label class="label cursor-pointer items-start gap-3 text-sm whitespace-normal @md:col-span-2">
			<input
				class="checkbox checkbox-sm checkbox-primary"
				{disabled}
				{...campos.consumidor_final.as('checkbox', inicial.consumidor_final as never)}
			/>
			<span>
				<span class="font-medium text-base-content">Despachar declarado como consumidor final</span>
				<span class="block">
					El envío se declara a nombre de consumidor final, no de la empresa.
				</span>
			</span>
		</label>
	</div>
</div>
