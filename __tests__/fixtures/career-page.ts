/** A career page shaped like the league's: a title, the player's image, and
 * one table per kind of statistic under its own heading. All of it synthetic. */
export const HEADSHOT = "synthetichead0001";
export const headshotUrl = (asset = HEADSHOT) =>
  `https://static.www.nfl.com/image/private/f_auto,q_auto/league/${asset}`;

export type Table = { title: string; headers: string[]; rows: (string | number)[][] };

const PASSING = "YEAR TEAM G ATT COMP PCT YDS AVG LNG TD INT 1st 1st% 20+ SCK SCKY RATE".split(" ");
const RUSHING = "YEAR TEAM G ATT YDS AVG LNG TD 1st 1st% 20+ 40+ FUM".split(" ");

export const passing = (rows: Table["rows"]): Table => ({
  title: "Passing",
  headers: PASSING,
  rows,
});
export const rushing = (rows: Table["rows"]): Table => ({
  title: "Rushing",
  headers: RUSHING,
  rows,
});

/** Two seasons of a passer: sacks were not counted in the first. */
export const PASSER: Table[] = [
  passing([
    [1966, "Synthetic Club", 14, 251, 156, 62.2, "2,257", 9, 83, 14, 3, 61, 24.3, 0, 26, 183, 105],
    [1965, "Synthetic Club", 12, 200, 100, 50, 1500, 7.5, 77, 10, 9, 0, 0, 0, 0, 120, 70],
    ["TOTAL", "", 26, 451, 256, 56.8, 3757, 8.3, 83, 24, 12, 61, 13.5, 0, 26, 303, 88],
  ]),
  rushing([
    [1966, "Synthetic Club", 14, 21, 104, 5, 21, 2, 0, 0, 0, 0, 0],
    [1965, "Synthetic Club", 12, 18, -4, -0.2, 8, 0, 0, 0, 0, 0, 0],
    ["TOTAL", "", 26, 39, 100, 2.6, 21, 2, 0, 0, 0, 0, 0],
  ]),
  {
    title: "Fumbles",
    headers: ["YEAR", "TEAM", "G", "FUM", "LOST", "FF", "OWN FR", "OPP FR", "TD"],
    rows: [
      [1966, "Synthetic Club", 14, 7, 0, "", "", "", ""],
      [1965, "Synthetic Club", 12, "", "", "", "", "", ""],
    ],
  },
];

export function careerPage(name: string, tables: Table[] = PASSER, asset = HEADSHOT) {
  const table = ({ title, headers, rows }: Table) =>
    `<div class="title"><h3 class="sub-title">${title}</h3></div><table class="stats">` +
    `<thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows
      .map((row) => `<tr>${row.map((cell) => `<td>\n ${cell} </td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
  return (
    `<!doctype html><html><head><title>${name} Career Stats | NFL.com</title></head><body>` +
    `<img src="https://static.www.nfl.com/image/upload/league/syntheticlogo0001">` +
    `<h1 class="visuallyhidden">${name} Career Stats | NFL.com</h1>` +
    `<img src="https://static.www.nfl.com/image/private/t_headshot/league/${asset}">` +
    `<h1>${name}</h1>${tables.map(table).join("")}</body></html>`
  );
}

/** What the site serves for an address it has no player at. */
export const MISSING_PAGE =
  "<!doctype html><html><head><title>player.DisplayName Career Stats | NFL.com</title></head>" +
  '<body><img src="https://static.www.nfl.com/image/upload/league/syntheticlogo0001"></body></html>';
