<script lang="ts">
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { FormErrors, FormFieldWrapper } from '#lib/ui/index.ts';
	import { login } from '#lib/modulos/auth/auth.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import Logo from '#lib/assets/Logo.png';

	let { data } = $props();

	const form = login;
	let entrando = $state(false);
</script>

<div class="flex min-h-screen flex-col items-center justify-center gap-4">
	<img src={Logo} alt="Conforma Logo" class="h-10 w-auto" />
	{#if data.empresaHost}
		<p class="text-sm text-suave">{data.empresaHost}</p>
	{/if}

	<form
		{...form.enhance(async (form) => {
			if (entrando) return;
			entrando = true;
			try {
				if (await form.submit()) {
					form.element.reset();
					toast.success('Bienvenido!');
					await goto(resolve(''));
				} else {
					toast.error('Error de validación');
				}
			} catch (error) {
				toast.error(mensajeServidor(error, 'Error del servidor'));
			} finally {
				entrando = false;
			}
		})}
	>
		<fieldset class="fieldset w-xs rounded-box border border-base-300 bg-base-200 p-4">
			<legend class="fieldset-legend">Iniciar Sesión</legend>

			<FormFieldWrapper id="usuario" label="Usuario">
				<input
					type="text"
					{...form.fields.username.as('text')}
					placeholder="Usuario"
					class="input-bordered input"
				/>
				{#each form.fields.username.issues() as issue (issue)}
					<p class="text-sm text-error">{issue.message}</p>
				{/each}
			</FormFieldWrapper>

			<FormFieldWrapper id="password" label="Password">
				<input
					{...form.fields.password.as('password')}
					placeholder="Contraseña"
					class="input-bordered input"
					autocomplete="current-password webauthn"
				/>
				{#each form.fields.password.issues() as issue (issue)}
					<p class="text-sm text-error">{issue.message}</p>
				{/each}
			</FormFieldWrapper>
			<FormErrors {form} />

			<button
				class="btn mt-4 btn-neutral btn-sm"
				type="submit"
				disabled={!!form.pending || entrando}
			>
				{form.pending || entrando ? 'Ingresando...' : 'Ingresar'}
			</button>
		</fieldset>
	</form>
</div>
