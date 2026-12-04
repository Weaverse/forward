export const dynamic = "force-dynamic";

import { agentsMdResponse } from "@/lib/routes/agents-md";

export function GET(request: Request) {
  return agentsMdResponse(request);
}
