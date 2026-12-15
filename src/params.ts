import { defineParams } from '@sveltejs/kit/params';
import * as v from 'valibot';

export const params = defineParams({
	entero: v.pipe(v.string(), v.regex(/^[1-9]\d{0,14}$/), v.toNumber())
});
