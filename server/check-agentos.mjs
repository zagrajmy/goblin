import { createAgentOsClient } from "@rivet-dev/agentos";

async function checkAgentOs() {
  const { RIVET_NAMESPACE: namespace, RIVET_TOKEN: token } = process.env;
  if (!namespace?.trim() || !token?.trim()) {
    console.error("Set RIVET_NAMESPACE and RIVET_TOKEN in the server environment.");
    return false;
  }
  const client = createAgentOsClient({ endpoint: "https://api.rivet.dev/", namespace, token });
  try {
    const vm = client.agentOS.getOrCreate(["my-vm"]);
    const result = await vm.v1.process.run({
      command: "sh",
      args: ["-c", "echo hello"],
      options: { captureStdio: true, timeoutMs: 10000 },
    });
    if (result.status.exitCode !== 0 || result.stdout.trim() !== "hello") {
      console.error(`Unexpected agentOS response (exit ${result.status.exitCode}).`);
      return false;
    }
    console.log(result.stdout.trim());
    return true;
  } finally {
    await client.dispose();
  }
}

try {
  if (!(await checkAgentOs())) process.exitCode = 1;
} catch {
  console.error("agentOS request failed. Check Rivet connectivity, namespace and token permissions.");
  process.exitCode = 1;
}
