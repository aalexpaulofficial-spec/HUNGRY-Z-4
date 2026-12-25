/** "Dr. Meera Rao" is greeted as Meera, not as Dr. */
export function firstName(name: string) {
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && /^(dr|prof|professor|mr|mrs|ms|miss|sir|smt|shri|sri)\.?$/i.test(words[0]!)) words.shift();
  return words[0] ?? name;
}
