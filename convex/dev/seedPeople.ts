/** Name and email pair for a synthetic Participant or Waitlist Entry in the dev seed dataset. */
export type SeedPerson = { name: string; email: string };

const NAMES = [
  "Aroha Ngata",
  "Liam Thompson",
  "Mele Tupou",
  "James Wilson",
  "Priyanka Sharma",
  "Tama Wiremu",
  "Charlotte Brown",
  "Hemi Parata",
  "Sione Fifita",
  "Grace Chen",
  "Ruby Taylor",
  "Nikau Henare",
  "Isla Robinson",
  "Wiremu Tipene",
  "Ana Faleolo",
  "Jack Anderson",
  "Anahera Pōmare",
  "Mia Patel",
  "Rawiri Walker",
  "Emily Clarke",
  "Kiri Tamihana",
  "Noah Singh",
  "Leilani Afamasaga",
  "Oliver Harris",
  "Te Rangi Paki",
  "Sophie Martin",
  "Mihi Rangihau",
  "Lucas Kim",
  "Talia Sapolu",
  "Hamish McDonald",
  "Hana Takerei",
  "Ethan Nguyen",
  "Losa Leota",
  "George Campbell",
  "Ngaio Tait",
  "Zoe Williams",
  "Manaia Toleafoa",
  "Ben Morrison",
  "Awhina Rehu",
  "Harper Scott",
  "Ravi Kumar",
  "Amelia Hughes",
  "Tipene Moko",
  "Lily Stewart",
  "Maka Havili",
  "Arlo Fraser",
  "Kahu Pene",
  "Ella Young",
  "Wei Zhang",
  "Frankie Bell",
] as const;

const DOMAINS = ["example.com", "example.org", "example.net"] as const;

function emailFor(name: string, index: number): string {
  const local = name
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z]+/g, ".");

  return `${local}@${DOMAINS[index % DOMAINS.length]}`;
}

/** Deterministic list of 50 synthetic people with generated example domain emails. */
export const seedPeople: readonly SeedPerson[] = NAMES.map((name, index) => ({
  name,
  email: emailFor(name, index),
}));

/** Returns up to `count` synthetic people starting at zero-based index `start`. */
export function seedPeopleSlice(start: number, count: number): SeedPerson[] {
  return seedPeople.slice(start, start + count);
}
