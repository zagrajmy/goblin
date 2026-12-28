import { ChatGPT, personalOperator } from "./chatgpt";

try {
  const operator = personalOperator(
    process.env.DISCORD_OPERATOR_IDS,
    undefined,
  );
  const auth = new ChatGPT(operator);
  if (process.argv[2] === "logout") {
    await auth.logout();
    console.log(
      "Removed the local ChatGPT login. Revoke app access in ChatGPT settings.",
    );
  } else {
    await auth.login((url) =>
      console.log("Continue with ChatGPT in your browser:\n" + url),
    );
    console.log(
      "Connected. Run npm run start:personal without OPENAI_API_KEY.",
    );
  }
} catch {
  console.error(
    "ChatGPT authentication failed. Check DISCORD_OPERATOR_IDS, local port 1455 and plan access.",
  );
  process.exitCode = 1;
}
