export function StaticPage({ title, intro, sections }: { title: string; intro: string; sections: Array<[string, string]> }) {
  return <div className="container-khd max-w-3xl py-12">
    <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
    <p className="mt-3 leading-7 text-muted-foreground">{intro}</p>
    {sections.map(([h, b]) => <section key={h} className="mt-8"><h2 className="text-lg font-bold">{h}</h2><p className="mt-2 leading-7 text-muted-foreground">{b}</p></section>)}
    <p className="mt-10 text-sm text-muted-foreground">Questions? Contact us through the <a className="font-medium text-primary hover:underline" href="/contact">Contact page</a> or WhatsApp.</p>
  </div>;
}
