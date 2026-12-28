"""What the critics say about albums that no curator wrote about, each in their own voice.

A line is about the record, the year or the wall, never about who someone is. {artist} can be one person or a band, so it
needs a verb that fits both, such as "managed". It shouldn't claim to have heard something
that may not be on the record: what is known about an album goes in with one of the names below, and a line is only used
when all of its names are known.

- {title}, {artist}, {year}: always known
- {tracks}, {opener}, {closer}: how many tracks, and the first and last
- {minutes}: how long it is. {long}, {long_minutes}: its longest track, from 7 minutes. {discs}: from two
- {before}: the favorite of that year until this one came. {instead}: what hangs in front of it
- {favorites}: how many there have been for that year, from three. {times}: albums by this artist on the wall, from two
- {age}: how many years ago, from 25

A sticky note holds 200 characters. Notes on reviews and the lines in ANYTHING have no names.
"""

ANYTHING = {
    "gordon": [
        "Observed from start to finish. Two minor faults. I have written them down and will not be discussing them.",
        "Pulled away smoothly. Kept a steady speed. I have passed people for less, though not many.",
        "One serious fault, on the second side. The candidate knows which.",
        "Good control throughout. I put my pen down for a while. That does not happen often.",
        "Showed off once. Once is a minor. I was watching for twice.",
        "Passed. I shook no hands, but I did think about it in the car.",
        "Hesitated where it could have gone. I prefer that to the other thing.",
        "Not a pass today. Come back in six months. I mean that kindly, and I will be here.",
    ],
    "roz": [
        "Played it at the end of a long night. Three people stayed for it. They're the ones you want at a party, love.",
        "Not one for the dance floor. One for the kitchen, with the good people.",
        "I know exactly which uncle this gets up. God bless him.",
        "Somebody's first dance, this. I can always tell. It'd have me in bits behind the decks.",
        "You can't dance to all of it. You can dance to enough of it.",
        "I'd put this on at ten past nine and stand well back.",
        "Never cleared a floor with this. Never filled one either. Lovely for the buffet.",
        "If nobody's ever sung this at you in a taxi, you've been getting the wrong taxis.",
    ],
    "connie": [
        "Before you say who this sounds like, ask who they were listening to. I'll hold.",
        "Read the small print on the back. That's where the people who did the work are.",
        "Somebody told them to turn it down. You can hear that they didn't. Good.",
        "I've had callers on about this one all week. Half of them were wrong, and I put them all through.",
        "Lovely record. Now find out who owns it.",
        "The critics called this a surprise. It was only a surprise to the critics.",
        "This belongs to the people who needed it. The rest of us are borrowing it.",
        "Never mind what it's worth. Who got paid?",
    ],
    "abel": [
        "I know this one by the ceiling. It is better than I had been led to believe by the lampshade.",
        "To whom it may concern: a little lower after ten, please. But do not turn it off.",
        "I had meant to complain about this. I wrote the note and then stood there holding it.",
        "This may be played on Sundays. I have thought about it, and I have no objection.",
        "The cat left the room. I stayed.",
        "I do not know what it is about. I had the kettle on. I let the kettle wait.",
        "It is a great deal of noise for one evening. I noticed when it stopped, and I was sorry.",
        "Could you play the quiet one again? I did not catch the name through the floor.",
    ],
    "ottoline": [
        "See also: nearly everything. I've started a second card.",
        "Filed under three headings, and it's happy under none of them. The best ones never are.",
        "This has a cousin somewhere on this wall. I won't say where. Go and look.",
        "Nobody makes a record alone. This one brought the whole family.",
        "I went to look up one thing about this and it is now four hours later.",
        "Somebody will borrow from this. Somebody always does. I'm keeping the drawer open.",
        "Is it good? I couldn't tell you. It's connected.",
        "Do not shelve this next to its influences. They'll talk all night.",
    ],
}

ABOUT_ALBUM = {
    "gordon": [
        "{tracks} tracks, all present. “{closer}” parks neatly at the end. I like a candidate who knows where to stop.",
        "“{long}” went on for {long_minutes} minutes. The limit is not posted, so I can't mark it. I did look at my watch.",
        "{minutes} minutes. I timed it. No faults in the timing.",
        "Overtook {before} to get here. Mirrors were checked, I hope. {before} is still visible behind.",
        "Pulled in behind {instead}. Correct distance. Good manners. I'd have let it go first.",
        "{favorites} attempts at {year}. Most people pass by the third.",
        "{artist}, seen {times} times on this wall. Repeat candidates are usually nervous. This one isn't.",
        "Built in {year} and still on the road after {age} years. They don't all manage that. Certificate renewed.",
        "{discs} discs. I had to bring a second sheet. It had fewer marks on it than the first.",
        "“{opener}” moves off without checking whether anyone is ready. One minor. The rest is very tidy.",
    ],
    "roz": [
        "“{opener}” first, and no messing about. That's how you start a night.",
        "“{closer}” is what you play when the lights come up and nobody wants their coat.",
        "{long_minutes} minutes of “{long}”! That's me off for a sandwich and back before anyone's noticed.",
        "{minutes} minutes. That's the starters and most of the speeches. I could work with that.",
        "You moved {before} for this? {before} was still dancing, love.",
        "It's behind {instead} now, but give it a minute. The good ones always get asked back up.",
        "{favorites} favorites for {year}. You're like me with a request list. Play them all.",
        "{times} by {artist}. When one works, you play another. That's not a habit, it's a set.",
        "{age} years old and I'd still get three generations up with it. Try that with a tablecloth.",
        "{year}! I've got a table at the back who only came for {year}.",
    ],
    "connie": [
        "{year}. Look up who else was making this that year and didn't get the poster.",
        "Everybody rings me about “{opener}”. Nobody rings about “{closer}”. Tonight we start at the end.",
        "{age} years on, and I'd still like to see the contract.",
        "{tracks} songs. Read the names under every one of them out loud. It takes a minute. They waited longer.",
        "You took {before} down for this. {before} has a right of reply. Lines are open.",
        "Behind {instead}, is it? I know a lot of good records that got put behind something.",
        "{times} by {artist}. That's what I call support. Now buy one directly.",
        "“{long}” takes {long_minutes} minutes because it has something to say. Let it finish.",
        "{discs} discs. Someone at the label will have said one was enough. Someone was overruled. Good.",
        "{favorites} different favorites for {year}. Finally, somebody who hears more than one side.",
    ],
    "abel": [
        "{minutes} minutes. I am always grateful to know when a thing will end. I had expected to be more grateful.",
        "“{long}” lasts {long_minutes} minutes. I was on the stairs with my coat on. I sat down on the stairs.",
        "“{closer}” is the last one, I believe. After that I can hear the clock again.",
        "“{opener}” gave me a start. I had a full cup. I have since moved the cup.",
        "I had got used to {before}. One does. I dare say I shall get used to this.",
        "You used to play this one, before {instead}. I noticed. I would not have said anything.",
        "{times} records by {artist}. I know the footsteps by now.",
        "I heard this {age} years ago, through a different ceiling. It has kept better than the ceiling.",
        "{discs} discs. So that was the pause. I thought you had gone to bed.",
        "{favorites} favorites for {year}. I heard every one of them arrive. The second had the best manners.",
    ],
    "ottoline": [
        "{year}: see also everything else on this wall within two years of it. They were all listening to each other.",
        "Play “{closer}” and then “{opener}” again. It's a circle! They're nearly always a circle.",
        "Cross-reference: {before}. You took it down, but they're still touching. I approve.",
        "Now shelved behind {instead}, which is the most interesting thing you could have done with it. Compare.",
        "{artist} appears {times} times. I've drawn a line between them. It goes straight through somebody else's record.",
        "{age} years old. Its grandchildren are on other people's walls. Do go and visit.",
        "“{long}”, {long_minutes} minutes. There are at least three other songs living in there. I have cards for two.",
        "{favorites} favorites for {year}. That isn't indecision. That's a bibliography.",
        "{tracks} tracks, {tracks} cards. I started with “{opener}” and had to order more cards.",
        "{discs} discs. One for each drawer it belongs in. How thoughtful.",
    ],
}

# Reviews are put together from an opening, a middle and a closing by the same critic. Each list has at least two parts
# that need nothing but a title, an artist and a year.
REVIEWS = {
    "gordon": {
        "headlines": ["Test Report: {title}", "{artist}: Result of Examination", "{title}, With Remarks"],
        "openings": [
            "Candidate: {artist}. Vehicle: {title}. Year of manufacture: {year}. Conditions on the day were dry, with some traffic from the kitchen.",
            "I examined {title} on a weekday morning, with the window closed. I do it the same way for everyone. It is the only fair way.",
            "The candidate moved off with “{opener}”. I had not finished adjusting my seat. I made a note of it, and then I made a second note, which said: good.",
        ],
        "middles": [
            "I look for three things. Do they know where they are going, do they let others pass, and do they stop when they should. {artist} managed two of them without being asked. The third I will come to.",
            "People think I enjoy the faults. I don't. I sit there hoping, every time, that I will have nothing to write. There was a stretch in the middle of {title} where my pen did not touch the paper. I should like that to be noted.",
            "It runs to {minutes} minutes over {tracks} tracks. I have no complaint about the distance. I have failed shorter ones for wandering.",
            "“{long}” is {long_minutes} minutes long. A long road tells you more than a short one. Anyone can hold it together to the end of the street.",
        ],
        "closings": [
            "Result: pass, with three minors. I do not say well done. I say that you may now drive on your own, which is the same thing.",
            "Result: not on this occasion. I have seen what {artist} can do when nobody is watching, and I would like to see that in the test.",
            "Result: pass. I went round again afterwards. There is no box for that on the form.",
            "It finished with “{closer}”, close to the kerb and perfectly straight. Result: pass. I sat in the car a little longer than I needed to.",
        ],
    },
    "roz": {
        "headlines": ["{title}: Did They Get Up?", "{artist}, Table Nine and Me", "What {title} Does to a Room"],
        "openings": [
            "Right. You can read what the clever ones say about {title}, or you can ask somebody who has watched people's feet for a living.",
            "I judge a record by the aunties. If the aunties put their bags down, it's a good record. So I tried {title} on them.",
            "You put “{opener}” on and you look at the door to the smoking area. If they come back in, you're all right. They came back in.",
        ],
        "middles": [
            "It isn't all for dancing, and that's fine. A night needs somewhere to put your shoes back on. {title} pushes when it should and lets people find their drinks when it shouldn't, and you can't teach that.",
            "There's always one lad by the speaker who says he only likes proper music. I watched him. His foot went first, then the knee. By the end he was explaining {artist} to the bride's mother.",
            "It's {minutes} minutes. I've known marriages feel longer. I'd play the first half before the cake and save the rest for the ones who won't go home.",
            "People ask me for {year} all the time. What they want is to be who they were in {year}, for about four minutes. This does that. I've seen their faces.",
        ],
        "closings": [
            "So did they get up? Not all of them. The right ones did. It's staying in the box, love.",
            "Would I play it at yours? I'd play it at mine. That's the highest I go.",
            "I'll be honest, it emptied the floor. Then I played it on my own, packing up, and I had to stop and sit on the amp. Not everything's for a party.",
            "And then “{closer}”, with the lights up, and two people still going in the middle who only met at seven. That's my review. Those two.",
        ],
    },
    "connie": {
        "headlines": ["{title}: Who's Asking?", "Line One Is About {artist}", "{title}, and the Names on the Back"],
        "openings": [
            "Good evening, you're through to Connie. Tonight it's {title}, and before anybody tells me it's a classic, I'd like to know who decided.",
            "I opened the lines on {title} and the first caller said that {artist} came out of nowhere. Nobody comes out of nowhere. Somewhere is just a place that critics don't visit.",
            "It says {year} on the back of this. I'd like you to think about who was on the radio in {year}, and who was only on mine.",
        ],
        "middles": [
            "When you love a record, you owe it a bit of homework. Who wrote it? Who played on it? Who was in the room and isn't in the photograph? It took me ten minutes, and I love {title} more for it, not less.",
            "A gentleman on line two said it was only music. I asked him what he played when his father died. He went quiet, and then he told me. It's never only music. You can hear that {artist} knew.",
            "There are {tracks} songs here, and everyone will tell you about “{opener}”. So I played “{closer}” instead, twice, and the switchboard lit up. People do know. You only have to ask them.",
            "I don't need a record to agree with me. I need it to mean it. There are places on {title} where I'd have argued. I'd have had {artist} in the studio, and I'd have made the tea.",
        ],
        "closings": [
            "So that's my verdict. Play it loud, pay for it, and say their names right. You're listening to Connie.",
            "Is it perfect? No. I've met perfect. It was usually somebody else's work with the names taken off. I'll have this.",
            "I went in to pick a fight with {title}, and I came out humming. I'm not too proud to say so on the air.",
            "My complaint isn't with the record. It's with everyone who told you it was the only one. Start here. Don't stop here.",
        ],
    },
    "abel": {
        "headlines": ["Regarding {title}", "A Note About Last Night", "{title}, As Heard From Below"],
        "openings": [
            "Dear neighbor, I am writing about {title}, which I heard last night between nine and ten. I did not hear all of it. The bathroom has no ceiling to speak of.",
            "I would like to begin by saying that the building is old and that nobody is to blame. {artist} came through it as if it were a curtain.",
            "At first I took “{opener}” for the plumbing. I say this without malice. It is quite good plumbing.",
        ],
        "middles": [
            "I had intended to knock. I took the broom from the cupboard, and I stood on the chair. One hears rather better from the chair. I can recommend it.",
            "You will know the words, I suppose. From here there are none, only somebody who is upset, and then somebody who is less upset. I found that I was following it closely.",
            "It went on for {minutes} minutes. I know because my program was on, and I missed it. I could not tell you what happened in the program. I could hum you the other.",
            "“{long}” took {long_minutes} minutes, and I had time to wash up, dry, and put away. Then I took out a clean plate and washed that.",
        ],
        "closings": [
            "I must ask you to keep it down after ten. Before ten, I must ask you to keep it up. Yours sincerely, Abel, ground floor.",
            "I do not say that I like it. I say that on the evenings when you are out, it is very quiet here. Yours, Abel.",
            "In conclusion, it is too loud, it is too long, and I should be glad to know the name of the person who sings. Respectfully, Abel.",
            "After “{closer}” you walked across the floor and put it on again. I would have done the same. Good night. Abel.",
        ],
    },
    "ottoline": {
        "headlines": ["{title}: See Also", "Where to File {artist}", "Some Cards Concerning {title}"],
        "openings": [
            "Main entry: {title}. {artist}, {year}. I had meant to write one card. I am now on the back of the ninth, and I've begun to use the envelopes.",
            "People come to the desk and ask whether {title} is any good. I never know what to say. I ask them what they heard last, and we go from there, and then it's closing time.",
            "Start with “{opener}”. Now, who else begins like that? No, don't tell me. Yes! And who taught them?",
        ],
        "middles": [
            "Every record is a letter to an older one. Sometimes it's a thank-you and sometimes it's a complaint. {title} reads to me like a reply that took years to write, and the angry parts have been crossed out, but you can hold it up to the light.",
            "The trouble with genres is that the drawers were built before the records came in. I tried {artist} in four of them. In each one the neighbors looked up, and shifted over, and seemed to know them already.",
            "Take the wall that this hangs on. Go one record to the left, and one to the right. Between them, those three have an argument going that began long before {year}, and I don't believe that whoever hung them there did it by accident.",
            "There are {tracks} tracks, and I could send you somewhere different from each of them. “{closer}” alone would keep you out until Thursday.",
        ],
        "closings": [
            "Filed under: pending. That isn't a criticism. My favorite things are all pending.",
            "See also the record that you are thinking of right now. Yes, that one. I thought so too.",
            "I'm told that a review should end with a verdict. Mine is a map. You are here. Off you go.",
            "Is it good? It led me to three others, and one of them led me back. I should think that's what good is.",
        ],
    },
}

# ---- Notes on what an owner wrote ----------------------------------------------

ON_REVIEWS = {
    "gordon": {
        "any": ["Clear, and in the right order. One minor for the adjectives.", "You signalled that opinion well in advance. Thank you. Many don't.", "I disagree with the result, but the paperwork is excellent."],
        "short": ["Is that it? I have written longer reports about a bollard.", "Brief. Stopped safely. Pass."],
        "long": ["I read every line of this. Two minors, both for speed. I turned the page faster than I should have."],
    },
    "roz": {
        "any": ["This! Read this one out at the wedding!", "You've got me wanting to play it, and I've already packed the van.", "I don't agree with a word, love, but I'd dance with you."],
        "short": ["Short and sweet. The best man could learn from this.", "That's not a review, that's a request slip. I'll allow it."],
        "long": ["Longer than the speeches, and I didn't look at the bar once."],
    },
    "connie": {
        "any": ["Finally, somebody who isn't paid to say it. You're on the air.", "Good. Now say it louder, and say who wrote the songs.", "I've read the professionals on this one. They didn't notice what you noticed."],
        "short": ["Caller, don't hang up. You were just getting started.", "Is that all? You had the whole page. Take up room."],
        "long": ["They'd have cut this down at any magazine. That's what's wrong with magazines."],
    },
    "abel": {
        "any": ["So that is what it is about. I had wondered. Thank you for writing it down.", "I heard you pacing before you wrote this. It was worth the pacing.", "I see it quite differently, but then I see it from underneath."],
        "short": ["I have had longer notes from the milkman. His were about milk.", "A short one. I had just put my glasses on."],
        "long": ["I read this standing up, at the door, in my coat. I missed the bus. I am not complaining, for once."],
    },
    "ottoline": {
        "any": ["May I keep a copy? It goes with something. I don't know what yet.", "You've written the card I couldn't. I've filed it in front of mine.", "This reminds me of another review, on another wall. You two should meet."],
        "short": ["The shortest card in the drawer. Things will grow around it.", "See also: the rest of this review, when you've written it."],
        "long": ["I've had to give this a drawer of its own. I'm not sorry. I like opening it."],
    },
}

# ---- Mail about the wall --------------------------------------------------------

WELCOMES = "roz"
WELCOME = [
    "Hello, love,\n\nI saw the light on and a wall with records on it, so I've let myself in. I hope that's all right. There are a few of us. We're not real critics. We're not real at all, if I'm honest, but we do have opinions.\n\nYou'll find notes on your records. Gordon marks things. Connie asks who got paid. Mr. Abel lives downstairs and hears everything. Ottoline will tell you what it's all related to, so have a chair ready. If somebody's rude, pull it off and put it in the bin. It's what the bin's for.\n\nNow put something on.\n\nRoz",
    "Hello, you,\n\nWord got round that there's a new wall, so we all came at once. Sorry about the coats.\n\nYou should know that we made ourselves up, the five of us, so don't go looking for us in the phone book. But we've listened to a lot, and we'll stick a note on whatever we've got something to say about. Answer back! Half of us only do it for the arguing.\n\nIf you want us to go easy on something, hang it next to something worse.\n\nRoz",
]
# Who writes, once a wall has this many years.
YEARS = {
    5: ("gordon", "Interim report.\n\nThis wall now holds {years} years. I began at {first} and proceeded in order, as one should. Spacing between records: good. Use of nails: adequate.\n\nI stopped at {favorite} for longer than the form allows for. No fault was found. I looked twice.\n\nYou may continue.\n\nG. Pell"),
    10: ("ottoline", "To the keeper of this wall,\n\n{years} years! That's enough for it to begin talking to itself. I stood in the middle, about halfway between {first} and {last}, and I could hear it.\n\nI've made a card for each record and laid them all out on the floor, and {favorite} turns out to be touching nearly everything. I don't suppose you planned that. Nobody ever does. It's my favorite thing about people.\n\nDo keep going. I've ordered more cards.\n\nOttoline Reeve"),
    20: ("connie", "Good evening, you're through to Connie, and I'm calling you for once.\n\n{years} years on one wall. From {first} to {last}, and nobody paid you to say any of it. I've known men with columns who never said as much, or meant it.\n\nI had a caller ask me who decides what matters in music. I told them about you. I said there's somebody with {favorite} on the wall who just went ahead and decided.\n\nDon't let anybody tidy it.\n\nConnie"),
    40: ("abel", "Dear neighbor,\n\nI have now lived beneath {years} years of music. I counted them, on the backs of envelopes. The first was {first}, and the last I heard was {last}.\n\nI have written to you before about the noise. I would like to withdraw some of those letters. I would like to keep the one about the bass.\n\nLast week it was quiet for two days, and I came up to see if you were well. I did not knock. I heard {favorite} begin, and I went back down.\n\nYours sincerely,\nAbel, ground floor"),
}
