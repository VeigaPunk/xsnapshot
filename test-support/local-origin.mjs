const invalidPort = value => new Error(`XSNAPSHOT_PORT must be an integer between 1024 and 65535 (received ${JSON.stringify(value)}).`);

export function localPort(environment = process.env) {
  const value = environment.XSNAPSHOT_PORT;
  if (value === undefined) return 8788;
  if (!/^\d+$/.test(value)) throw invalidPort(value);
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw invalidPort(value);
  return port;
}

export function localOrigin(environment = process.env) {
  return `http://127.0.0.1:${localPort(environment)}`;
}
