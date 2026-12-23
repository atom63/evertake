// What a Shortlist account looks like after a few months: feedback for Daybook, a made-up booking calendar.
// Times are counted back from now, so "2h" reads "2h" in every recording, whenever it runs.
export const STATUSES = { new: 'New', planned: 'Planned', building: 'Building', shipped: 'Shipped' }
export const TAGS = ['Calendar', 'Payments', 'Clients', 'Integrations', 'Mobile']

const CUSTOMERS = [
  ['mara', 'Mara Lindqvist', 'Northlight Pilates', 49],
  ['theo', 'Theo Okafor', 'Okafor Physio', 129],
  ['june', 'June Park', 'Parkside Tattoo', 49],
  ['sol', 'Sol Reyes', 'Reyes & Daughters', 79],
  ['anika', 'Anika Rao', 'Stillwater Yoga', 129],
  ['bruno', 'Bruno Keller', 'Keller Cuts', 29],
  ['wren', 'Wren Adeyemi', 'Little Ferns Nursery', 79],
  ['otis', 'Otis Grant', 'Grant Guitar Lessons', 29],
  ['lucia', 'Lucía Ferro', 'Ferro Dental', 199],
  ['kit', 'Kit Nakamura', 'Paper Crane Studio', 49],
]

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// title, details, tag, status, votes, MRR behind it, voters, age
const REQUESTS = [
  ['Take a deposit when someone books', 'No-shows cost me two afternoons last month. If clients paid 20% up front I could stop chasing people by text.', 'Payments', 'new', 64, 4820, 'theo lucia mara june', 2 * HOUR],
  ['Two-way Google Calendar sync', 'I still copy bookings over by hand every Sunday night. When I block time in Google, Daybook should know.', 'Integrations', 'building', 118, 9340, 'anika theo wren sol', 5 * HOUR],
  ['Waitlist for full classes', 'When somebody cancels, the next person in line should get the spot without me doing anything.', 'Calendar', 'planned', 87, 6150, 'mara anika kit otis', 9 * HOUR],
  ['Let clients reschedule themselves', 'Half my inbox is “can we do Thursday instead?”. A link in the reminder would fix it.', 'Clients', 'planned', 73, 5480, 'sol bruno lucia wren', DAY],
  ['Apple Pay on the booking page', 'Most people book from their phone and give up when they have to find a card.', 'Payments', 'new', 41, 2960, 'june kit bruno', DAY + 3 * HOUR],
  ['Text reminders the day before', 'Email reminders go unread. Texts don’t.', 'Clients', 'shipped', 96, 7210, 'lucia theo otis mara', 2 * DAY],
  ['Repeat bookings every two weeks', 'My regulars come every other Tuesday. I book the same slot 26 times a year.', 'Calendar', 'building', 58, 3870, 'otis sol wren', 2 * DAY],
  ['Export clients to a spreadsheet', 'My accountant asks for this every quarter.', 'Clients', 'new', 29, 1740, 'wren lucia', 3 * DAY],
  ['Home screen widget for today', 'I check the next appointment between clients with wet hands. One glance would do.', 'Mobile', 'planned', 36, 2130, 'bruno june mara', 4 * DAY],
  ['Buffer time between appointments', 'I need ten minutes to clean the room.', 'Calendar', 'shipped', 81, 5900, 'june anika theo', 6 * DAY],
  ['Send new bookings to Slack', 'The front desk lives in Slack.', 'Integrations', 'new', 22, 1980, 'lucia anika', 8 * DAY],
  ['Work offline in the studio', 'The basement has no signal.', 'Mobile', 'new', 17, 890, 'kit otis', 11 * DAY],
]

export function seed() {
  const now = Date.now()
  return {
    user: { id: 'ines', name: 'Ines Moreau', role: 'Founder' },
    workspace: 'Daybook',
    customers: CUSTOMERS.map(([id, name, company, mrr]) => ({ id, name, company, mrr })),
    requests: REQUESTS.map(([title, details, tag, status, votes, mrr, voters, age], i) => ({
      id: 100 + REQUESTS.length - i,
      title,
      details,
      tag,
      status,
      votes,
      voted: false,
      mrr,
      voters: voters.split(' '),
      at: now - age,
    })),
  }
}
