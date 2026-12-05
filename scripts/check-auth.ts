import "dotenv/config";

async function main() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key)
    throw new Error("Set the server's Supabase URL and Secret key.");
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
  });
  if (!response.ok)
    throw new Error(
      `Failed to retrieve Supabase Auth settings (${response.status})`,
    );
  const settings = await response.json();
  const checks = {
    emailPasswordEnabled: settings.external?.email === true,
    googleEnabled: settings.external?.google === true,
  };
  console.log(
    JSON.stringify(
      {
        checks,
        googleCallbackUrl: `${url}/auth/v1/callback`,
        note: "This only shows whether the providers are switched on. Test a real Google login in the browser too.",
      },
      null,
      2,
    ),
  );
  if (Object.values(checks).some((value) => !value)) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
