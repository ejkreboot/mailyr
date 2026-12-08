export interface Quote {
	text: string;
	author: string;
}

export const QUOTES: Quote[] = [
	{ text: 'The only way of discovering the limits of the possible is to venture a little way past them into the impossible.', author: 'Arthur C. Clarke' },
	{ text: 'The Earth is the cradle of humanity, but one cannot live in the cradle forever.', author: 'Konstantin Tsiolkovsky' },
	{ text: 'Exploration is in our nature. We began as wanderers, and we are wanderers still.', author: 'Carl Sagan' },
	{ text: 'Look up at the stars and not down at your feet.', author: 'Stephen Hawking' },
	{ text: 'Per aspera ad astra. Through hardships to the stars.', author: 'Latin proverb' },
	{ text: 'We choose to go to the Moon in this decade and do the other things, not because they are easy, but because they are hard.', author: 'John F. Kennedy' },
	{ text: 'If I have seen further it is by standing on the shoulders of Giants.', author: 'Isaac Newton' },
	{ text: 'Imagination is more important than knowledge.', author: 'Albert Einstein' },
	{ text: 'What is now proved was once only imagined.', author: 'William Blake' },
	{ text: 'Nothing in life is to be feared, it is only to be understood.', author: 'Marie Curie' },
	{ text: 'The best way out is always through.', author: 'Robert Frost' },
	{ text: 'I am not afraid of storms, for I am learning how to sail my ship.', author: 'Louisa May Alcott' },
	{ text: 'The journey of a thousand miles begins with a single step.', author: 'Lao Tzu' },
	{ text: 'Do the difficult things while they are easy and do the great things while they are small.', author: 'Lao Tzu' },
	{ text: 'The impediment to action advances action. What stands in the way becomes the way.', author: 'Marcus Aurelius' },
	{ text: 'Waste no more time arguing about what a good man should be. Be one.', author: 'Marcus Aurelius' },
	{ text: 'It is not that we have a short time to live, but that we waste a lot of it.', author: 'Seneca' },
	{ text: 'Well done is better than well said.', author: 'Benjamin Franklin' },
	{ text: 'Lost time is never found again.', author: 'Benjamin Franklin' },
	{ text: 'Hide not your talents. They for use were made.', author: 'Benjamin Franklin' },
	{ text: 'Well begun is half done.', author: 'Aristotle' },
	{ text: 'No man ever steps in the same river twice.', author: 'Heraclitus' },
	{ text: 'Knowing is not enough; we must apply. Willing is not enough; we must do.', author: 'Johann Wolfgang von Goethe' },
	{ text: 'Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.', author: 'Samuel Beckett' },
	{ text: 'Mighty things from small beginnings grow.', author: 'John Dryden' },
	{ text: 'Begin at the beginning, and go on till you come to the end: then stop.', author: 'Lewis Carroll' },
	{ text: 'He who has a why to live can bear almost any how.', author: 'Friedrich Nietzsche' },
	{ text: 'Not everything that is faced can be changed, but nothing can be changed until it is faced.', author: 'James Baldwin' },
	{ text: 'You must do the thing you think you cannot do.', author: 'Eleanor Roosevelt' },
	{ text: 'Do what you can, with what you have, where you are.', author: 'Theodore Roosevelt' },
	{ text: 'Plans are worthless, but planning is everything.', author: 'Dwight D. Eisenhower' },
	{ text: 'Courage is grace under pressure.', author: 'Ernest Hemingway' },
	{ text: 'Hope is the thing with feathers that perches in the soul.', author: 'Emily Dickinson' },
	{ text: 'There is nothing like looking, if you want to find something.', author: 'J. R. R. Tolkien' },
	{ text: 'What is essential is invisible to the eye.', author: 'Antoine de Saint-Exupéry' },
	{ text: 'Try to be a rainbow in someone’s cloud.', author: 'Maya Angelou' },
	{ text: 'Genius is one percent inspiration and ninety-nine percent perspiration.', author: 'Thomas Edison' },
	{ text: 'The best time to plant a tree was twenty years ago. The second best time is now.', author: 'Proverb' },
	{ text: 'Fall seven times, stand up eight.', author: 'Japanese proverb' },
	{ text: 'We are all in the gutter, but some of us are looking at the stars.', author: 'Oscar Wilde' },
	{ text: 'To live is the rarest thing in the world. Most people exist, that is all.', author: 'Oscar Wilde' },
	{ text: 'The cosmos is within us. We are made of star-stuff.', author: 'Carl Sagan' }
];

/** The same quote all day, a different one each day. `dayKey` is a local `YYYY-MM-DD`. */
export function quoteOfTheDay(dayKey: string): Quote {
	const day = Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / 86_400_000);
	return QUOTES[((day % QUOTES.length) + QUOTES.length) % QUOTES.length];
}
