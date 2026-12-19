// Die eine Schreibweise, in der die Hilfe sucht (Durchsicht von #488, S4): Filter, Rangfolge und Markierung vergleichen
// beide Seiten erst nach `searchText`. Seit der globalen Suche (#1060) steht sie in shared/search.ts, denn der Server sucht
// mit derselben; hier nur weitergereicht.
export { searchQuery, searchText } from '../../shared/search.ts'
