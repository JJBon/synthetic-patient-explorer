export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 p-8">
      <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">
        Synthetic data only — a demo, not medical advice.
      </p>
      <h1 className="text-3xl font-semibold">Synthetic Patient Explorer</h1>
      <p className="text-lg">
        Bring a patient&apos;s records together from several providers into one timeline the patient controls,
        ask questions about them, and share the answers with a doctor.
      </p>
      <p className="text-sm text-gray-500">Work in progress for the AWS &ldquo;Amplify Your Ideas&rdquo; hackathon.</p>
    </main>
  );
}
