// Says where the launch form is shown. The page shows no form unless this answers with the user's network.
import live from "../../site/js/mainnet-config.js";

// country: two letters, from Netlify. When it is unknown, the form stays closed.
export const decide = ({ launch }, country) => {
  if (!launch.open.length || (launch.send && !launch.report)) return { open: [], why: "closed" };
  return country && !launch.blockedCountries.includes(country) ? { open: launch.open } : { open: [], why: "country" };
};

export default async (request, context) => new Response(JSON.stringify(decide(live, context?.geo?.country?.code)), {
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});

export const config = { path: "/api/launch", method: "GET" };
