import "dotenv/config";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pool } from "../src/lib/db";
import { loginSchema, roleSchema } from "../src/lib/contracts";
import { hashPassword } from "../src/lib/server/auth";

async function password() {
  if (!process.stdin.isTTY) {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    return input.replace(/\r?\n$/, "");
  }
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const input = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
  });
  process.stderr.write("Password: ");
  try {
    return await input.question("");
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}
async function main() {
  const { values } = parseArgs({
    options: { role: { type: "string" }, username: { type: "string" } },
  });
  const role = roleSchema.parse(values.role);
  const data = loginSchema.parse({
    username: values.username,
    password: await password(),
  });
  if (data.password.length < 12) throw new Error("口令至少 12 字符");
  const username = data.username.toLowerCase();
  await pool.query(
    "insert into users(username,password_hash,role) values($1,$2,$3)",
    [username, await hashPassword(data.password), role],
  );
  console.log("已添加账号 " + username);
}
main()
  .catch((error) => {
    console.error(error.code === "23505" ? "用户名已存在" : error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
