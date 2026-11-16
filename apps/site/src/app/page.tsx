export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-3 p-6">
      {/* Plain <img>: the emblem is a small fixed-size raster, so the image optimizer adds nothing. */}
      <img src="/brand/emblem.webp" alt="Escolinha JP" width={80} height={78} />
      <div>
        <h1 className="text-3xl font-semibold text-primary">Escolinha JP</h1>
        <span aria-hidden className="mt-2 block h-1 w-12 rounded-full bg-accent" />
      </div>
      <p className="text-muted-foreground">Site em construção.</p>
    </main>
  );
}
