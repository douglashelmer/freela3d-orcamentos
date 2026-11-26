// Liga o app iOS do painel (Atlaz, br.com.helmer.atlaz, TestFlight) a este
// domínio, pras senhas salvas com Face ID (webcredentials). O app declara
// webcredentials:dash.projetoatlaz.com. Team ID = Helmer LTDa.
export function GET() {
  return Response.json(
    { webcredentials: { apps: ['VNN8JL22C5.br.com.helmer.atlaz'] } },
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  )
}
