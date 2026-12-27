import { t } from '../../public/shared/i18n.js';

export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** Parse req.body with a zod schema; reply 400 with the first problem. Our own messages are translated; zod's stay English. */
export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    throw fail(400, `${i.path.join('.') || 'input'}: ${t(i.message)}`);
  }
  return r.data;
}
