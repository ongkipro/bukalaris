// T-160: `node src/check-config.ts web|worker` (or both) in the `migrate` image, with the environment of that process: everything the
// process would refuse to start on, in one list and without opening a database. Names variables, never values. Exit 0 = it would start.
import { assertProductionSecrets, type SecretRole } from "./platform/boot-secrets.ts";
import { productionConfigNotes, productionConfigProblems } from "./platform/production-config.ts";

const roles = process.argv.slice(2);
if (roles.length === 0 || roles.some((r) => r !== "web" && r !== "worker")) {
  console.error("usage: node src/check-config.ts web|worker [worker]");
  process.exit(2);
}
process.env.NODE_ENV = "production";
for (const role of roles as SecretRole[]) {
  const problems = productionConfigProblems(role);
  try {
    assertProductionSecrets(role);
  } catch (err) {
    problems.unshift(...(err as Error).message.replace(/^SEC-22: /, "").split("; "));
  }
  const unique = [...new Set(problems)]; // both checks can name the same variable
  for (const p of unique) console.log(`- ${p}`);
  for (const n of productionConfigNotes(role)) console.log(`- note: ${n}`);
  console.log(unique.length ? `${role}: ${unique.length} problem(s)` : `${role}: configuration complete`);
  if (unique.length) process.exitCode = 1;
}
