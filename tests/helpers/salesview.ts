import type { FastifyInstance } from 'fastify';

interface ViewLead {
  id: string;
}

/**
 * Everything a salesperson can see: what the page opens with, plus every page of open leads in each of their services.
 * Tests use it to ask "can this person see that lead?".
 */
export async function salesView(app: FastifyInstance, cookie: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const get = async (url: string) => app.inject({ method: 'GET', url, headers: { cookie } });
  const boot = await get('/api/sales/bootstrap');
  const body = JSON.parse(boot.body) as Record<string, unknown>;
  if (boot.statusCode !== 200) return { status: boot.statusCode, body };
  const leads = new Map((body['leads'] as ViewLead[]).map((l) => [l.id, l]));
  for (const workspace of body['workspaces'] as { id: string }[]) {
    for (let page = 0; ; page += 1) {
      const res = await get(`/api/sales/leads?service=${workspace.id}&page=${page}`);
      const result = JSON.parse(res.body) as { page: number; leads: ViewLead[] };
      if (result.page !== page) break;
      for (const lead of result.leads) leads.set(lead.id, lead);
      if (result.leads.length < 20) break;
    }
  }
  return { status: boot.statusCode, body: { ...body, leads: [...leads.values()] } };
}
