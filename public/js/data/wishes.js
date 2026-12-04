// Birthday message writer. It runs on your device from hand-written phrase banks. It is NOT an AI model and it never sends anything anywhere.
// English is the fullest (it also uses the relationship). The other languages have shorter banks of plain, gender-neutral wording and three tones:
// read a message through before you send it, and edit it freely.

export const RELATIONSHIPS = [['friend', 'Friend'], ['best-friend', 'Best friend'], ['mom', 'Mum / Mom'], ['dad', 'Dad'], ['sister', 'Sister'], ['brother', 'Brother'], ['partner', 'Partner'], ['child', 'Son / Daughter'], ['grandparent', 'Grandparent'], ['colleague', 'Colleague'], ['boss', 'Boss / Manager'], ['teacher', 'Teacher'], ['neighbour', 'Neighbour'], ['other', 'Someone special']];
export const TONES = [['warm', 'Warm'], ['funny', 'Funny'], ['heartfelt', 'Heartfelt'], ['cheerful', 'Cheerful'], ['formal', 'Formal']];
export const LANGUAGES = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['it', 'Italiano'], ['hi', 'हिन्दी (Hindi)']];
export const LENGTHS = [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']];
export const CARD_TITLES = { en: 'Happy Birthday', es: 'Feliz cumpleaños', fr: 'Joyeux anniversaire', de: 'Alles Gute zum Geburtstag', pt: 'Feliz aniversário', it: 'Buon compleanno', hi: 'जन्मदिन मुबारक' };

// Which tones exist in a language. Outside English there are three.
export const tonesFor = (lang) => (lang === 'en' ? TONES : TONES.filter(([id]) => ['warm', 'funny', 'formal'].includes(id)));
export const usesRelationship = (lang) => lang === 'en';

const NB = ' '; // keeps French "!" ":" from wrapping onto a line of their own

// ------------------------------------------------------------------ English
// Tones: warm, heartfelt, funny, cheerful, formal. `rel` lines are keyed by relationship, then by tone group (warm covers heartfelt and cheerful).
const EN = {
  greet: {
    warm: ['Happy birthday, {name}!', 'Wishing you a wonderful birthday, {name}!', 'Happy birthday to you, {name}!'],
    heartfelt: ['Happy birthday, {name}.', 'Today is all about you, {name}.', 'Thinking of you today, {name}.'],
    funny: ['Happy birthday, {name}! Another year older, still fabulous.', 'Happy birthday, {name}! You’re not old, you’re vintage.', 'Happy birthday, {name}! Let’s pretend the candles are for the atmosphere.'],
    cheerful: ['Happy birthday, {name}!', 'Hip hip hooray, it’s your birthday, {name}!', 'It’s your day, {name}! Happy birthday!'],
    formal: ['Happy birthday, {name}.', 'Warmest wishes on your birthday, {name}.', 'Best wishes on your birthday, {name}.'],
  },
  short: {
    warm: ['Wishing you a day as wonderful as you are.', 'May your day be full of laughter, cake and everything you love.', 'Here’s to a happy, healthy and joyful year ahead.', 'May all your birthday wishes come true.'],
    heartfelt: ['The world is brighter with you in it.', 'I’m so grateful you’re in my life.', 'May this year give you everything you’ve been hoping for.', 'You deserve every good thing coming your way.'],
    funny: ['Eat cake first, ask questions later.', 'Age is just a number. Cake is a lifestyle.', 'May your coffee be strong and your candles be few.', 'Another year, another reason to eat cake.'],
    cheerful: ['May your day be full of smiles, music and cake!', 'Make a big wish and blow out every candle!', 'Wishing you sunshine, surprises and lots of fun!', 'Time for cake, confetti and the biggest smile!'],
    formal: ['Wishing you good health and happiness in the year ahead.', 'May the coming year bring you success and joy.', 'Best wishes for a pleasant day and a prosperous year.', 'Please accept my warmest wishes for a wonderful birthday.'],
  },
  wish: {
    warm: ['I hope your day is filled with laughter, love and everything that makes you happy.', 'May this new year bring you joy, good health and plenty of reasons to smile.', 'You deserve a day as special as you are.', 'Here’s to good times, good people and good cake.', 'I hope the year ahead is gentle with you and full of lovely surprises.', 'May every wish you make today come true.'],
    heartfelt: ['You make the people around you feel seen, and I hope today you feel just as appreciated.', 'I hope this year brings you peace, courage and the kind of happiness that stays.', 'Thank you for the kindness you share so freely. It matters more than you know.', 'May the year ahead be everything you’ve worked and hoped for.', 'I’m wishing you rest, joy and time with the people you love most.'],
    funny: ['I’d say you’re getting older, but you’re really just getting more expensive to buy candles for.', 'May your birthday be full of cake, and may nobody ask how many candles it takes.', 'You’re not getting older, you’re levelling up.', 'Today you’re allowed to eat dessert for breakfast. That’s basically the law.', 'May your Wi-Fi be strong and your plans be cancelled in favour of snacks.', 'The best part of getting older is that you still have the same great friends. Hello!'],
    cheerful: ['I hope today is packed with smiles, great music and your favourite treats!', 'Make it loud, make it sweet, make it a birthday to remember!', 'May this year be your brightest one yet!', 'Dance a little, laugh a lot and enjoy every minute!', 'Here’s to cake, confetti and the best day ever!'],
    formal: ['I wish you continued success, good health and happiness in the year ahead.', 'May the coming year bring you many opportunities and moments of joy.', 'It is a pleasure to know you, and I send my warmest wishes on this occasion.', 'I hope you are able to enjoy a well-deserved day of celebration.', 'Please accept my sincere wishes for a happy and prosperous year.'],
  },
  rel: {
    friend: { warm: ['I’m lucky to have a friend like you.', 'Thank you for being such a good friend.'], funny: ['Friends like you are the reason I have such good stories.'], formal: ['It has been a pleasure to know you.'] },
    'best-friend': { warm: ['You’re the friend I couldn’t do life without.', 'Thank you for always being there, in the good times and the bad.'], funny: ['Thanks for being my partner in crime, and my alibi.'], formal: ['I value our friendship greatly.'] },
    mom: { warm: ['Thank you for everything you do. You’re the heart of our family.', 'Thank you for your love, your patience and your endless support.'], funny: ['Thank you for always being right, even when I didn’t want to admit it.'], formal: ['Thank you for all that you have done for me.'] },
    dad: { warm: ['Thank you for always being someone I can count on.', 'Thank you for your advice, your support and your strength.'], funny: ['Thank you for the advice, the lifts and the very questionable jokes.'], formal: ['Thank you for all that you have done for me.'] },
    sister: { warm: ['I’m so glad I got you as a sister.', 'Thank you for being my friend as well as my sister.'], funny: ['Thanks for always knowing exactly how to annoy me. It’s a gift.'], formal: ['I am grateful to have you as a sister.'] },
    brother: { warm: ['I’m so glad I got you as a brother.', 'Thank you for being my friend as well as my brother.'], funny: ['Thanks for being the only person who understands our family jokes.'], formal: ['I am grateful to have you as a brother.'] },
    partner: { warm: ['Every day with you feels like a gift.', 'I’m so happy to share my life with you.'], funny: ['Thank you for putting up with me. I promise to keep being worth it.'], formal: ['I am grateful for every day we share.'] },
    child: { warm: ['Watching you grow is my greatest joy. I’m so proud of you.', 'You make every day brighter, and I’m so proud of you.'], funny: ['You make every day an adventure, and I wouldn’t change a thing.'], formal: ['I am very proud of you.'] },
    grandparent: { warm: ['Thank you for your stories, your love and your wisdom.', 'Thank you for all the love you’ve given our family.'], funny: ['You’re proof that the best things get better with age.'], formal: ['Thank you for your wisdom and your kindness.'] },
    colleague: { warm: ['It’s a pleasure to work with you.', 'Thank you for being such a great teammate.'], funny: ['Thanks for making even the long meetings bearable.'], formal: ['It has been a pleasure working alongside you.'] },
    boss: { warm: ['Thank you for your guidance and support.'], funny: ['Thank you for being the kind of boss who brings cake.'], formal: ['Thank you for your guidance and leadership.'] },
    teacher: { warm: ['Thank you for everything you’ve taught us.', 'Thank you for making learning something to look forward to.'], funny: ['You make learning fun, and today it’s your turn to have fun.'], formal: ['Thank you for everything you have taught us.'] },
    neighbour: { warm: ['We’re lucky to have you as a neighbour.'], funny: ['Thank you for being the kind of neighbour who lends sugar and never judges.'], formal: ['It is a pleasure to have you as a neighbour.'] },
    other: { warm: ['You make the world a little brighter.', 'I’m so glad you’re in my life.'], funny: ['You make ordinary days a lot more fun.'], formal: ['It is a pleasure to know you.'] },
  },
  age: { casual: ['{age} looks fantastic on you.', 'Cheers to {age} years of being you.', '{age} and still going strong.'], formal: ['Congratulations on reaching {age}.'] },
  memory: { casual: ['I still smile when I think of {memory}.', 'I’ll never forget {memory}.'], formal: ['I will always remember {memory} fondly.'] },
  loves: { casual: ['I hope today is full of {loves}.', 'May today bring plenty of {loves}.'], formal: ['I hope your day includes plenty of {loves}.'] },
  close: { warm: ['With love,', 'Warmest wishes,', 'Sending you a big hug,'], heartfelt: ['With all my love,', 'Always thinking of you,'], funny: ['Cake wishes and candle dreams,', 'Yours in cake,'], cheerful: ['Party on!', 'Lots of love and confetti,'], formal: ['Kind regards,', 'With best wishes,'] },
};

// ------------------------------------------------------------------ Other languages (warm / funny / formal)
// Wording avoids words that change with the writer's or the reader's gender. `age`, `memory` and `loves` add what you typed after a colon or as a number,
// so they work with any grammar you type.
const OTHER = {
  es: {
    greet: { warm: ['¡Feliz cumpleaños, {name}!', '¡Muchas felicidades, {name}!', '¡Que cumplas muchos más, {name}!'], funny: ['¡Feliz cumpleaños, {name}! Otro año más de ser increíble.', '¡Feliz cumpleaños, {name}! Las velas ya no caben en el pastel.'], formal: ['Le deseo un feliz cumpleaños, {name}.', 'Reciba mis mejores deseos en su cumpleaños, {name}.'] },
    short: { warm: ['Que tengas un día tan especial como tú.', 'Te deseo un año lleno de alegría y salud.', 'Que hoy se cumplan todos tus deseos.'], funny: ['Primero el pastel, después las preguntas.', 'La edad es solo un número; el pastel, un estilo de vida.'], formal: ['Le deseo salud y felicidad en el año que comienza.', 'Que el nuevo año le traiga mucho éxito y alegría.'] },
    wish: { warm: ['Que este nuevo año venga lleno de alegría, salud y momentos inolvidables.', 'Te deseo un día lleno de risas, cariño y muchas sorpresas.', 'Que se cumplan todos tus sueños.', 'Gracias por ser parte de mi vida.', 'Que hoy estés rodeado de las personas que más quieres.'], funny: ['Hoy está permitido comer postre en el desayuno.', 'No estás envejeciendo, estás mejorando con los años.', 'Que tu café sea fuerte y tus velas pocas.'], formal: ['Le deseo mucho éxito y felicidad en el año que comienza.', 'Reciba mis mejores deseos en este día tan especial.', 'Con mucho gusto le envío mis más cordiales felicitaciones.'] },
    age: { casual: ['Cumplir {age} te sienta de maravilla.', 'Feliz cumpleaños número {age}.'], formal: ['Le felicito por sus {age} años.'] },
    memory: { casual: ['Siempre recordaré este momento: {memory}.'], formal: ['Guardo un grato recuerdo de este momento: {memory}.'] },
    loves: { casual: ['Que hoy tengas mucho de lo que más te gusta: {loves}.'], formal: ['Que hoy disfrute de lo que más le gusta: {loves}.'] },
    close: { warm: ['Con cariño,', 'Un abrazo grande,'], funny: ['Con cariño y pastel,'], formal: ['Cordialmente,', 'Con mis mejores deseos,'] },
  },
  fr: {
    greet: { warm: [`Joyeux anniversaire, {name}${NB}!`, `Bon anniversaire, {name}${NB}!`, `Que cette journée soit belle, {name}${NB}!`], funny: [`Joyeux anniversaire, {name}${NB}! Un an de plus, et toujours aussi formidable.`, `Joyeux anniversaire, {name}${NB}! Les bougies ne tiennent plus sur le gâteau.`], formal: ['Je vous souhaite un très joyeux anniversaire, {name}.', 'Recevez tous mes voeux d’anniversaire, {name}.'] },
    short: { warm: ['Que cette journée soit aussi belle que toi.', 'Je te souhaite une belle année pleine de joie.', 'Que tous tes souhaits se réalisent aujourd’hui.'], funny: ['Mange d’abord le gâteau, pose les questions ensuite.', 'L’âge n’est qu’un chiffre, le gâteau est un mode de vie.'], formal: ['Je vous souhaite santé et bonheur pour l’année à venir.', 'Que cette nouvelle année vous apporte réussite et joie.'] },
    wish: { warm: ['Que cette nouvelle année t’apporte joie, santé et de beaux moments.', 'Je te souhaite une journée remplie de rires, de tendresse et de surprises.', 'Que tous tes rêves se réalisent.', 'Merci d’être dans ma vie.', 'J’espère que cette journée sera pleine de gens qui te font sourire.'], funny: ['Aujourd’hui, le dessert au petit-déjeuner est autorisé.', 'Tu ne vieillis pas, tu te bonifies.', 'Que ton café soit fort et tes bougies peu nombreuses.'], formal: ['Je vous souhaite beaucoup de réussite et de bonheur pour l’année qui commence.', 'Veuillez recevoir mes meilleurs voeux en ce jour spécial.', 'C’est un plaisir de vous connaître, et je vous adresse mes plus chaleureuses félicitations.'] },
    age: { casual: ['{age} ans, ça te va à merveille.', 'À {age} ans, tu rayonnes plus que jamais.'], formal: ['Toutes mes félicitations pour vos {age} ans.'] },
    memory: { casual: [`Je n’oublierai jamais ce moment${NB}: {memory}.`], formal: [`Je garde un excellent souvenir de ce moment${NB}: {memory}.`] },
    loves: { casual: [`Que ta journée soit remplie de ce que tu aimes${NB}: {loves}.`], formal: [`Que votre journée soit remplie de ce que vous aimez${NB}: {loves}.`] },
    close: { warm: ['Avec toute mon affection,', 'Je t’embrasse,'], funny: ['Avec des gâteaux et des bougies,'], formal: ['Cordialement,', 'Avec mes meilleurs voeux,'] },
  },
  de: {
    greet: { warm: ['Alles Gute zum Geburtstag, {name}!', 'Herzlichen Glückwunsch zum Geburtstag, {name}!', 'Ich wünsche dir einen wunderschönen Geburtstag, {name}!'], funny: ['Alles Gute zum Geburtstag, {name}! Ein Jahr älter und immer noch großartig.', 'Alles Gute zum Geburtstag, {name}! Die Kerzen passen kaum noch auf die Torte.'], formal: ['Ich gratuliere Ihnen herzlich zum Geburtstag, {name}.', 'Zu Ihrem Geburtstag wünsche ich Ihnen alles Gute, {name}.'] },
    short: { warm: ['Ich wünsche dir einen Tag, der so schön ist wie du.', 'Auf ein glückliches und gesundes neues Lebensjahr.', 'Mögen heute alle deine Wünsche in Erfüllung gehen.'], funny: ['Erst Kuchen, dann Fragen.', 'Alter ist nur eine Zahl, Kuchen ist eine Lebenseinstellung.'], formal: ['Ich wünsche Ihnen Gesundheit und Glück im neuen Lebensjahr.', 'Möge das neue Lebensjahr Ihnen Erfolg und Freude bringen.'] },
    wish: { warm: ['Ich wünsche dir einen Tag voller Lachen, Liebe und schöner Überraschungen.', 'Möge das neue Lebensjahr dir Glück, Gesundheit und viele schöne Momente bringen.', 'Mögen all deine Wünsche in Erfüllung gehen.', 'Danke, dass es dich gibt.', 'Ich hoffe, du verbringst den Tag mit den Menschen, die dir am Herzen liegen.'], funny: ['Heute darf man Kuchen zum Frühstück essen.', 'Du wirst nicht älter, sondern besser.', 'Möge dein Kaffee stark und deine Kerzenzahl klein sein.'], formal: ['Ich wünsche Ihnen im neuen Lebensjahr viel Erfolg und Freude.', 'Bitte nehmen Sie meine besten Wünsche zu diesem besonderen Tag entgegen.', 'Es ist eine Freude, Sie zu kennen, und ich sende Ihnen meine herzlichsten Glückwünsche.'] },
    age: { casual: ['{age} steht dir ausgezeichnet.', 'Auf {age} Jahre voller Freude!'], formal: ['Herzlichen Glückwunsch zu Ihrem {age}. Geburtstag.'] },
    memory: { casual: ['Ich werde diesen Moment nie vergessen: {memory}.'], formal: ['Ich erinnere mich gern an diesen Moment: {memory}.'] },
    loves: { casual: ['Ich hoffe, dein Tag ist voll von dem, was du liebst: {loves}.'], formal: ['Ich hoffe, Ihr Tag ist voll von dem, was Sie mögen: {loves}.'] },
    close: { warm: ['Alles Liebe,', 'Herzliche Grüße,'], funny: ['Mit Kuchen und Kerzen,'], formal: ['Mit freundlichen Grüßen,', 'Mit besten Wünschen,'] },
  },
  pt: {
    greet: { warm: ['Feliz aniversário, {name}!', 'Parabéns, {name}!', 'Muitas felicidades, {name}!'], funny: ['Feliz aniversário, {name}! Mais um ano e continua incrível.', 'Feliz aniversário, {name}! As velas já não cabem no bolo.'], formal: ['Desejo-lhe um feliz aniversário, {name}.', 'Receba os meus melhores cumprimentos pelo seu aniversário, {name}.'] },
    short: { warm: ['Desejo um dia tão especial quanto você.', 'Que este novo ano seja cheio de alegria e saúde.', 'Que hoje todos os seus desejos se realizem.'], funny: ['Primeiro o bolo, depois as perguntas.', 'A idade é só um número; o bolo é um estilo de vida.'], formal: ['Desejo-lhe saúde e felicidade no ano que se inicia.', 'Que o novo ano lhe traga sucesso e alegria.'] },
    wish: { warm: ['Que este novo ano traga muita alegria, saúde e momentos inesquecíveis.', 'Desejo um dia cheio de risos, carinho e surpresas para você.', 'Que todos os seus sonhos se realizem.', 'Agradeço por você fazer parte da minha vida.', 'Que o seu dia seja cheio de gente que lhe faz bem.'], funny: ['Hoje é permitido comer sobremesa no café da manhã.', 'Você não está envelhecendo, está ficando cada vez melhor.', 'Que o seu café seja forte e as suas velas sejam poucas.'], formal: ['Desejo-lhe muito sucesso e felicidade no ano que começa.', 'Receba os meus melhores votos neste dia especial.', 'Com todo o prazer, envio-lhe as minhas mais cordiais felicitações.'] },
    age: { casual: ['{age} anos combinam muito com você.', 'Aos {age} anos, você está cada vez mais radiante.'], formal: ['Parabéns pelos seus {age} anos.'] },
    memory: { casual: ['Nunca vou esquecer este momento: {memory}.'], formal: ['Guardo boas recordações deste momento: {memory}.'] },
    loves: { casual: ['Que o seu dia seja cheio do que você mais gosta: {loves}.'], formal: ['Que o seu dia seja cheio daquilo de que mais gosta: {loves}.'] },
    close: { warm: ['Com carinho,', 'Um grande abraço,'], funny: ['Com bolo e velinhas,'], formal: ['Cordialmente,', 'Com os melhores cumprimentos,'] },
  },
  it: {
    greet: { warm: ['Buon compleanno, {name}!', 'Tanti auguri, {name}!', 'Tantissimi auguri di buon compleanno, {name}!'], funny: ['Buon compleanno, {name}! Un anno in più e sempre in gran forma.', 'Buon compleanno, {name}! Le candeline non stanno più sulla torta.'], formal: ['Le porgo i miei migliori auguri di buon compleanno, {name}.', 'Tanti auguri di buon compleanno, {name}.'] },
    short: { warm: ['Ti auguro una giornata speciale come te.', 'Un anno pieno di gioia e di salute.', 'Che oggi tutti i tuoi desideri si avverino.'], funny: ['Prima la torta, poi le domande.', 'L’età è solo un numero; la torta è uno stile di vita.'], formal: ['Le auguro salute e serenità per il nuovo anno.', 'Che il nuovo anno le porti successo e gioia.'] },
    wish: { warm: ['Ti auguro un anno pieno di gioia, salute e momenti indimenticabili.', 'Che sia una giornata piena di risate, affetto e sorprese.', 'Che tutti i tuoi desideri si avverino.', 'Grazie per far parte della mia vita.', 'Spero che la tua giornata sia piena di persone che ti fanno sorridere.'], funny: ['Oggi il dolce a colazione è permesso.', 'Non invecchi, migliori con il tempo.', 'Che il tuo caffè sia forte e le tue candeline poche.'], formal: ['Le auguro molto successo e felicità per il nuovo anno.', 'Accolga i miei migliori auguri in questa giornata speciale.', 'Con grande piacere le invio i miei più cordiali auguri.'] },
    age: { casual: ['{age} anni ti stanno benissimo.', 'Auguri per i tuoi {age} anni!'], formal: ['Complimenti per i suoi {age} anni.'] },
    memory: { casual: ['Non dimenticherò mai questo momento: {memory}.'], formal: ['Conservo un bel ricordo di questo momento: {memory}.'] },
    loves: { casual: ['Spero che la tua giornata sia piena di ciò che ami: {loves}.'], formal: ['Spero che la sua giornata sia piena di ciò che ama: {loves}.'] },
    close: { warm: ['Con affetto,', 'Un abbraccio,'], funny: ['Con torta e candeline,'], formal: ['Cordiali saluti,', 'Con i migliori auguri,'] },
  },
  hi: {
    greet: { warm: ['जन्मदिन की हार्दिक शुभकामनाएँ, {name}!', 'जन्मदिन मुबारक हो, {name}!', 'आपको जन्मदिन की ढेर सारी बधाइयाँ, {name}!'], funny: ['जन्मदिन मुबारक हो, {name}! उम्र बढ़ रही है, पर आपकी चमक और बढ़ रही है।', 'जन्मदिन मुबारक हो, {name}! मोमबत्तियाँ अब केक पर समाती नहीं हैं।'], formal: ['आपको जन्मदिन की हार्दिक शुभकामनाएँ, {name}।', 'जन्मदिन के इस शुभ अवसर पर आपको बधाई, {name}।'] },
    short: { warm: ['आपका दिन आपकी तरह ही खास हो।', 'आने वाला साल खुशियों और सेहत से भरा हो।', 'आज आपकी हर इच्छा पूरी हो।'], funny: ['पहले केक, सवाल बाद में।', 'उम्र तो बस एक संख्या है, केक ज़िंदगी का तरीका है।'], formal: ['आने वाले वर्ष में आपको स्वास्थ्य और सुख प्राप्त हो।', 'नया वर्ष आपके लिए सफलता और आनंद लेकर आए।'] },
    wish: { warm: ['आपका आने वाला साल खुशियों, सेहत और प्यार से भरा हो।', 'यह दिन आपके लिए ढेर सारी खुशियाँ और खूबसूरत पल लेकर आए।', 'ईश्वर करे आपकी हर इच्छा पूरी हो।', 'आपकी मुस्कान हमेशा यूँ ही बनी रहे।', 'आपका दिन उन लोगों के साथ बीते जो आपको सबसे प्यारे हैं।'], funny: ['आज नाश्ते में मिठाई खाने की पूरी छूट है।', 'उम्र के साथ आपकी खूबियाँ और निखरती जा रही हैं।', 'आपकी चाय कड़क रहे और केक की मोमबत्तियाँ कम।'], formal: ['आने वाले वर्ष में आपको सफलता और सुख प्राप्त हो।', 'इस विशेष दिन पर मेरी हार्दिक शुभकामनाएँ स्वीकार करें।', 'आपसे परिचित होना मेरे लिए सम्मान की बात है। जन्मदिन की बहुत-बहुत बधाई।'] },
    age: { casual: ['{age} साल की उम्र आप पर बहुत जँचती है।'], formal: ['{age}वें जन्मदिन पर आपको हार्दिक बधाई।'] },
    memory: { casual: ['वह पल हमेशा याद रहेगा: {memory}।'], formal: ['वह पल हमेशा याद रहेगा: {memory}।'] },
    loves: { casual: ['आज का दिन उन सब चीज़ों से भरा हो जो आपको पसंद हैं: {loves}।'], formal: ['आज का दिन उन सब चीज़ों से भरा हो जो आपको पसंद हैं: {loves}।'] },
    close: { warm: ['ढेर सारे प्यार के साथ,', 'शुभकामनाओं सहित,'], funny: ['केक और मोमबत्तियों के साथ,'], formal: ['सादर,', 'हार्दिक शुभकामनाओं सहित,'] },
  },
};

// ------------------------------------------------------------------ helpers
const ALIAS = { heartfelt: 'warm', cheerful: 'warm' };
const REL_GROUP = { warm: 'warm', heartfelt: 'warm', cheerful: 'warm', funny: 'funny', formal: 'formal' };
// A small seeded random generator (mulberry32), so "Shuffle" gives new ideas but the same seed always gives the same ones.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const book = (lang) => (lang === 'en' ? EN : OTHER[lang] || EN);
const toneBank = (lang, section, tone) => { const s = book(lang)[section] || {}; return s[tone] || s[ALIAS[tone]] || s.warm || []; };
const styleBank = (lang, section, tone) => { const s = book(lang)[section] || EN[section]; return tone === 'formal' ? s.formal : s.casual; };

// Greetings keep a {name} placeholder so the name can change without writing the message again. With no name, the placeholder and its comma go.
export const fillName = (text, name) => { const n = String(name || '').trim(); return n ? String(text).replaceAll('{name}', () => n) : String(text).replace(/,?\s*\{name\}/g, ''); };

// The text that goes on a card: the message, then the sign-off on one line ("With love, Sam") to save room.
export const cardText = (w) => [w.body, [w.closing, w.from].filter(Boolean).join(' ')].filter(Boolean).join('\n');
// The whole message, for pasting into a chat: greeting, message, sign-off.
export const fullText = (w, name) => [fillName(w.greeting, name), w.body, [w.closing, w.from].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');

// Returns up to `count` different messages: [{ id, greeting, body, closing, from }]. Fewer come back when the phrase bank for that language/tone is small.
export function writeWishes({ relationship = 'friend', tone = 'warm', language = 'en', length = 'medium', age = '', memory = '', loves = '', from = '', count = 4, seed = 1 } = {}) {
  const lang = LANGUAGES.some((l) => l[0] === language) ? language : 'en', r = rng(seed * 7919 + count), out = [], seen = new Set();
  const takeFrom = (arr, used) => { const pool = arr.filter((x) => !used.has(x)), src = pool.length ? pool : arr, v = src[Math.floor(r() * src.length)]; used.add(v); return v; };
  const a = /^\d{1,3}$/.test(String(age).trim()) && Number(age) > 1 ? String(Number(age)) : '', m = String(memory).trim(), lv = String(loves).trim(), f = String(from).trim();
  const relLines = usesRelationship(lang) ? (EN.rel[relationship] || EN.rel.other)[REL_GROUP[tone] || 'warm'] || [] : [];
  const usedGreetings = new Set(); // each idea gets its own greeting while there are unused ones
  for (let tries = 0; tries < 80 && out.length < count; tries++) {
    const used = new Set(), greetings = toneBank(lang, 'greet', tone), fresh = greetings.filter((g) => !usedGreetings.has(g)), greeting = takeFrom(fresh.length ? fresh : greetings, used), parts = [];
    if (length === 'short') parts.push(takeFrom(toneBank(lang, 'short', tone), used));
    else {
      parts.push(takeFrom(toneBank(lang, 'wish', tone), used));
      const extras = [];
      if (a) extras.push(takeFrom(styleBank(lang, 'age', tone), used).replace('{age}', () => a));
      if (m) extras.push(takeFrom(styleBank(lang, 'memory', tone), used).replace('{memory}', () => m));
      if (lv) extras.push(takeFrom(styleBank(lang, 'loves', tone), used).replace('{loves}', () => lv));
      if (relLines.length) parts.push(takeFrom(relLines, used)); // the relationship is always used when there is wording for it
      const want = length === 'long' ? 2 : 1; // whatever personal details were typed are used (one for medium, up to two for long)
      for (let i = 0; i < want && extras.length; i++) parts.push(extras.splice(Math.floor(r() * extras.length), 1)[0]);
      if (length === 'long') parts.push(takeFrom(toneBank(lang, 'wish', tone), used));
    }
    const body = parts.join(' '); if (seen.has(body)) continue; seen.add(body); usedGreetings.add(greeting);
    out.push({ id: `w${seed}-${out.length}`, greeting, body, closing: f ? takeFrom(toneBank(lang, 'close', tone), new Set()) : '', from: f });
  }
  return out;
}
