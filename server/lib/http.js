export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** Parse req.body with a zod schema; reply 400 with the first problem. */
export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    throw fail(400, `${i.path.join('.') || 'input'}: ${i.message}`);
  }
  return r.data;
}
