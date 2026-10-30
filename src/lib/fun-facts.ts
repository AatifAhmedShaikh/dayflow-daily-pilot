import { daysUntil } from "@/lib/time";

/** One a day, ten minutes after good morning, going round all of them before any repeats. */
export const FUN_FACTS = [
  "Your brain has about 86 billion neurons, and every skill you practise strengthens the links between them.",
  "In a well-known habit study, a new habit took 66 days on average to feel automatic. Keep showing up.",
  "In that same habit study, missing a single day didn't stop people forming the habit. One off day is fine.",
  "Spreading revision over several days helps you remember far more than cramming. It's called the spacing effect.",
  "Testing yourself beats rereading for long-term memory. Psychologists call it the testing effect.",
  "Saying something out loud helps you remember it better than reading it silently. It's called the production effect.",
  "Mixing different kinds of problems in one session helps you learn to tell them apart. It's called interleaving.",
  "Asking yourself why a fact is true, not just what it is, helps it stick.",
  "People who study expecting to teach the material learn it better than those expecting only a test.",
  "Teaching something to someone else is one of the best ways to learn it yourself.",
  "Stepping away from a hard problem can help you solve it later. It's called the incubation effect.",
  "Sleep helps lock in what you learned during the day. A good night is part of studying.",
  "A nap of 10 to 20 minutes can lift alertness without leaving you groggy.",
  "Even mild dehydration can affect mood and concentration. A glass of water is a quick win.",
  "In a Stanford study, walking raised people's creative output by around 60 percent. Ideas like a stroll.",
  "Exercise raises a protein called BDNF that helps brain cells grow and connect.",
  "Even a single workout can sharpen your focus for a couple of hours afterwards.",
  "Part of the good feeling after a run comes from endocannabinoids, feel-good chemicals your body makes itself.",
  "Spending around two hours a week in nature has been linked to better health and wellbeing.",
  "Writing down what you're grateful for, even briefly, has been linked to a better mood.",
  "Writing down exactly when and where you'll do something makes you much more likely to do it.",
  "Specific, challenging goals tend to beat a vague 'do your best'.",
  "Keeping track of your progress makes you more likely to reach a goal, especially when you write it down.",
  "In a study of daily work diaries, making progress on meaningful work was the biggest boost to motivation.",
  "The Pomodoro technique is named after the tomato-shaped kitchen timer its inventor used as a student.",
  "People who learned to juggle showed growth in parts of the brain that handle movement. Learning reshapes you.",
  "London taxi drivers who learn the city's streets develop a larger hippocampus, the brain's memory centre.",
  "Your brain uses about 20 percent of your body's energy while making up about 2 percent of its weight.",
  "Your heart beats around 100,000 times a day without you asking. You're more capable than you think.",
  "The lining of your stomach renews itself every few days. Fresh starts are built into you.",
  "Babies are born with around 300 bones. Many fuse together on the way to an adult's 206.",
  "Your nose can tell apart an enormous number of smells. One study put it at over a trillion.",
  "The Wright brothers' first powered flight in 1903 lasted 12 seconds. Big things start small.",
  "The first Harry Potter book was turned down by twelve publishers before one said yes.",
  "Stephen King's first novel, Carrie, was rejected around 30 times before it was published.",
  "Dr. Seuss's first book was rejected by more than 20 publishers.",
  "Michael Jordan didn't make his high school varsity team as a sophomore.",
  "Thomas Edison's team tested thousands of materials before finding a light bulb filament that lasted.",
  "Marie Curie is the only person to have won Nobel Prizes in two different sciences.",
  "Vincent van Gogh made around 900 paintings in about ten years. Steady work builds a body of work.",
  "Beethoven's Ninth Symphony premiered when he was almost completely deaf.",
  "Leonardo da Vinci kept to-do lists in his notebooks, full of things he wanted to learn.",
  "Benjamin Franklin began each day by asking himself, 'What good shall I do this day?'",
  "Edmund Hillary and Tenzing Norgay reached the top of Everest in 1953, after earlier expeditions turned back.",
  "Hubble's first images were blurry because of a flawed mirror. After a 1993 repair it changed astronomy.",
  "Voyager 1 has been travelling since 1977 and has reached interstellar space.",
  "The Apollo 11 guidance computer had far less memory than a modern phone, and it still reached the Moon.",
  "Mount Everest still grows by a few millimetres a year. Slow progress is still progress.",
  "The Grand Canyon was carved by the Colorado River over millions of years. Steady effort shapes big things.",
  "Some bamboo can grow close to a metre in a single day, once its roots are established. Roots first.",
  "A bristlecone pine in California is over 4,800 years old. Patience pays.",
  "Many trees are linked by underground fungal networks that can pass water and nutrients between them.",
  "A single sunflower head can hold well over a thousand seeds.",
  "Squirrels plant countless trees by forgetting where they buried their nuts.",
  "Honeybees tell each other where to find flowers with a waggle dance.",
  "Honeybees visit around two million flowers to make about half a kilogram of honey. Small steps add up.",
  "Honey found in ancient Egyptian tombs was still edible thousands of years later. Good work lasts.",
  "Ants can carry many times their own body weight.",
  "Octopuses have three hearts and blue blood.",
  "Octopuses can solve puzzles and unscrew jars to reach food inside.",
  "Starfish can regrow lost arms. Setbacks can be recovered from.",
  "Sea otters hold hands while they sleep so they don't drift apart. Lean on your people.",
  "Dolphins use signature whistles that work much like names.",
  "Crows can recognise individual human faces and remember them for years.",
  "Elephants can recognise themselves in a mirror, something only a few species can do.",
  "Rats make laughter-like sounds when tickled, too high-pitched for us to hear.",
  "Gentoo penguins offer pebbles to their partners when building a nest together.",
  "Cows are calmer when they're with a companion they know.",
  "Koalas sleep up to around 20 hours a day. Rest is not laziness.",
  "Hummingbirds can fly backwards.",
  "Butterflies taste with their feet.",
  "Wombats produce cube-shaped droppings. Nature is full of unexpected solutions.",
  "A group of flamingos is called a flamboyance. Bring some colour to today.",
  "Cheetahs can go from standing still to about 100 km/h in around three seconds.",
  "Arctic terns fly roughly 70,000 km a year between the Arctic and the Antarctic.",
  "Mantis shrimp have up to 16 kinds of colour receptors. We have three.",
  "Some tardigrades have survived being exposed to open space.",
  "Kangaroos can't easily walk backwards. Keep moving forward.",
  "A day on Venus is longer than its year. Take your time.",
  "Saturn is less dense than water.",
  "Neptune takes about 165 years to circle the Sun. It finished its first orbit since its discovery in 2011.",
  "The Moon drifts about 3.8 cm further from Earth every year.",
  "Earth carries you around the Sun at about 107,000 km/h. You're already moving fast.",
  "Sunlight takes about eight minutes to reach Earth. Eight minutes is enough to finish one small task.",
  "Light from many of the stars you can see tonight set off before you were born.",
  "A bolt of lightning is around five times hotter than the surface of the Sun.",
  "A fluffy cumulus cloud can weigh around 500 tonnes, and it still floats.",
  "The Eiffel Tower can grow about 15 cm in summer as its metal expands in the heat.",
  "Bananas are berries, but strawberries aren't.",
  "There are more possible games of chess than atoms in the observable universe. Every day can go a new way.",
];

const START = "2026-01-01";

/** A shuffled order of the facts for one 90-day round, the same on every device. */
function shuffled(round: number): number[] {
  // mulberry32, seeded by the round, so each round gets its own order
  let seed = (round * 2654435761) >>> 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = FUN_FACTS.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** A round's order, starting on a different fact from the one the last round ended on. */
function roundOrder(round: number): number[] {
  const order = shuffled(round);
  if (order[0] === shuffled(round - 1).at(-1)) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

/** The fact for a day: one a day in a random order, all 90 before any comes round again. */
export function funFactFor(date: string): string {
  const day = daysUntil(date, START);
  const round = Math.floor(day / FUN_FACTS.length);
  return FUN_FACTS[roundOrder(round)[day - round * FUN_FACTS.length]!]!;
}
