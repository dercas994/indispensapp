/** Le frasi dello sbadato. Una a caso, così non stufa. */
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

export const emptyPantry = () => pick([
  'La dispensa è vuota. O hai mangiato tutto, o hai dimenticato di segnarlo 🤔',
  'Qui non c’è niente. Nemmeno un barattolo di sottaceti dimenticato dal 2019.',
  'Vuoto cosmico. Il frigo ringrazia per la pausa.',
])

export const allGood = () => pick([
  'Tutto sotto controllo. Chi sei e cosa ne hai fatto dello sbadato?',
  'Nessuna scadenza in vista. Goditi il momento, non durerà 😌',
  'Zero emergenze. Il frigo è fiero di te.',
])

export function urgentBanner(expired: number, soon: number): string {
  if (expired > 0 && soon > 0) return `${expired} ${expired === 1 ? 'cosa è già scaduta' : 'cose sono già scadute'} e ${soon} ${soon === 1 ? 'sta' : 'stanno'} per farlo. Il frigo ti guarda male 👀`
  if (expired > 0) return pick([
    `${expired} ${expired === 1 ? 'prodotto è diventato' : 'prodotti sono diventati'} un esperimento scientifico 🧪`,
    `Allarme: ${expired} ${expired === 1 ? 'cosa scaduta' : 'cose scadute'}. Annusa con prudenza.`,
  ])
  if (soon > 0) return pick([
    `${soon} ${soon === 1 ? 'cosa scade' : 'cose scadono'} entro 3 giorni. È il momento di una cena creativa 🍳`,
    `Tic tac: ${soon} ${soon === 1 ? 'prodotto chiede' : 'prodotti chiedono'} di essere mangiati presto.`,
  ])
  return allGood()
}

export const consumed = () => pick(['Mangiato! Spreco evitato 🎉', 'Finito. Il pianeta ringrazia 🌍', 'Fatto fuori con onore 🫡'])
export const thrown = () => pick(['Buttato. Succede, non lo diremo a nessuno 🤫', 'Addio, ci mancherai (forse) 🗑️', 'RIP. La prossima volta lo salviamo.'])
