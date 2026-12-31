// Directory of how to cancel well-known US consumer subscriptions, plus detection of charges billed
// through an intermediary (Apple, Google Play, PayPal, Amazon). Pure module, safe for the browser.
// URLs were checked against official help pages on 2026-12-31 where reachable; others point at account or help roots.

export interface CancelGuide {
	/** Service name as the user knows it, e.g. "Netflix". */
	name: string;
	/** Registrable domain the service sends email from, e.g. "netflix.com". */
	domain: string;
	/** Deepest stable page where cancelling starts (account/subscription/membership page). https only. */
	url: string;
	/** 2–5 short imperative steps, each under ~90 characters, plain text, no numbering. */
	steps: string[];
	/** Support phone, only where cancelling by phone is common or required. */
	phone?: string;
	/** One short factual caveat, e.g. "Must be cancelled in person or by certified mail at some clubs." */
	note?: string;
}

export type BillingVia = 'apple' | 'google' | 'paypal' | 'amazon';

export interface ViaGuide {
	/** "Apple", "Google Play", "PayPal", "Amazon" */
	label: string;
	url: string;
	steps: string[];
}

/** Guides for charges billed through an intermediary: the subscription is cancelled there, not at the service. */
export const VIA_GUIDES: Record<BillingVia, ViaGuide> = {
	apple: {
		label: 'Apple',
		url: 'https://account.apple.com/account/manage/section/subscriptions',
		steps: [
			'Sign in to the Apple Account that is billed',
			'Choose the subscription',
			'Select Cancel Subscription and confirm'
		]
	},
	google: {
		label: 'Google Play',
		url: 'https://play.google.com/store/account/subscriptions',
		steps: [
			'Sign in to the Google account that is billed',
			'Select the subscription',
			'Choose Cancel subscription and follow the prompts'
		]
	},
	paypal: {
		label: 'PayPal',
		url: 'https://www.paypal.com/myaccount/autopay/',
		steps: [
			'Sign in and open Settings → Payments → Automatic payments',
			'Select the merchant',
			'Cancel the automatic payment',
			'Also cancel with the merchant so the plan itself ends'
		]
	},
	amazon: {
		label: 'Amazon',
		url: 'https://www.amazon.com/yourmembershipsandsubscriptions',
		steps: [
			'Sign in to the Amazon account that is billed',
			'Find the subscription or channel under Memberships & Subscriptions',
			'Choose to cancel it and confirm'
		]
	}
};

const VIA_PATTERNS: [BillingVia, RegExp][] = [
	['apple', /apple\.?\s?com[\s/]*bill|itunes[\s.]?com/i],
	['paypal', /paypal\s*\*/i],
	['google', /google\s*\*(?!\s*(?:ads|cloud|gsuite|workspace|fi\b|domains))|google\s+play/i],
	['amazon', /(?:amzn|amazon)\s*digital|prime\s*video\s*channels|amazon\s*channels/i]
];

/** The intermediary a raw bank description points to, e.g. "APPLE.COM/BILL 866-712-7753 CA" → 'apple'. */
export function billedVia(rawName: string): BillingVia | null {
	for (const [via, pattern] of VIA_PATTERNS) if (pattern.test(rawName)) return via;
	return null;
}

interface Entry extends CancelGuide {
	/** Normalised keys matched as a whole-word sequence anywhere in the merchant key. */
	aliases: string[];
	/** Normalised keys that must equal the whole merchant key. */
	exact?: string[];
}

const DIRECTORY: Entry[] = [
	// Video
	{ aliases: ['netflix', 'netflixcom'], name: 'Netflix', domain: 'netflix.com', url: 'https://www.netflix.com/cancelplan', steps: ['Sign in to the account that is billed', 'Select Cancel', 'Select Finish Cancellation'] },
	{ aliases: ['hulu'], name: 'Hulu', domain: 'hulu.com', url: 'https://secure.hulu.com/account', steps: ['Open your Account page', 'Under Your Subscription, select Cancel', 'Select Continue to Cancel if offered a pause', 'Select Cancel Subscription'] },
	{ aliases: ['disney plus', 'disneyplus'], exact: ['disney'], name: 'Disney+', domain: 'disneyplus.com', url: 'https://www.disneyplus.com/account', steps: ['Sign in and open Account', 'Under Subscription, choose Disney+', 'Select Cancel Subscription'] },
	{ aliases: ['hbo max', 'hbomax'], exact: ['max', 'maxcom', 'hbo'], name: 'HBO Max', domain: 'hbomax.com', url: 'https://help.hbomax.com/cancel', steps: ['Sign in at hbomax.com/subscription', 'Choose Cancel Your Subscription', 'Confirm'], note: 'If billed by a partner, cancel with that provider.' },
	{ aliases: ['paramount plus', 'paramountplus'], exact: ['paramount'], name: 'Paramount+', domain: 'paramountplus.com', url: 'https://www.paramountplus.com/account/', steps: ['Sign in and open Account', 'Under Subscription & Billing, select Cancel Subscription', 'Confirm'] },
	{ aliases: ['peacock tv', 'peacocktv', 'peacock premium'], exact: ['peacock'], name: 'Peacock', domain: 'peacocktv.com', url: 'https://www.peacocktv.com/help/article/cancellation', steps: ['Sign in and open Account → Plans & Payments', 'Choose Change or Cancel Plan', 'Follow the prompts to confirm'] },
	{ aliases: ['apple tv'], name: 'Apple TV+', domain: 'apple.com', url: 'https://account.apple.com/account/manage/section/subscriptions', steps: ['Sign in to your Apple Account', 'Select Apple TV', 'Choose Cancel Subscription'] },
	{ aliases: ['youtube premium', 'youtubepremium', 'youtube music', 'youtubemusic'], exact: ['youtube'], name: 'YouTube Premium', domain: 'youtube.com', url: 'https://www.youtube.com/paid_memberships', steps: ['Select Manage membership', 'Choose Deactivate', 'Follow the prompts to confirm'], note: 'If billed by Apple or Google Play, cancel there.' },
	{ aliases: ['youtube tv', 'youtubetv'], name: 'YouTube TV', domain: 'youtube.com', url: 'https://tv.youtube.com', steps: ['Select your profile photo → Settings → Membership', 'Choose Manage', 'Select Cancel membership and confirm'] },
	{ aliases: ['sling tv', 'slingtv'], exact: ['sling'], name: 'Sling TV', domain: 'sling.com', url: 'https://www.sling.com/help/en/account-questions/account-changes/pause-cancel-subscription', steps: ['Sign in to My Account', 'Select Cancel Subscription', 'Follow the prompts'] },
	{ aliases: ['fubo', 'fubotv'], name: 'Fubo', domain: 'fubo.tv', url: 'https://support.fubo.tv/hc/en-us/articles/360004457571', steps: ['Sign in and open your subscription settings', 'Select cancel subscription', 'Confirm the end date shown'], note: 'If you signed up through Roku or an app store, cancel there.' },
	{ aliases: ['espn plus', 'espn unlimited', 'espnplus'], exact: ['espn'], name: 'ESPN', domain: 'espn.com', url: 'https://support.espn.com/hc/en-us/articles/40377550796308', steps: ['Follow the cancel steps for how you are billed', 'Confirm the cancellation'], note: 'Disney bundle subscriptions are cancelled through Disney+.' },
	{ aliases: ['discovery plus', 'discoveryplus'], exact: ['discovery'], name: 'discovery+', domain: 'discoveryplus.com', url: 'https://help.discoveryplus.com/hc/en-us/articles/360053336814', steps: ['Sign in at discoveryplus.com', 'Choose your profile, then Account', 'Select Cancel in the Subscription section'] },
	{ aliases: ['crunchyroll'], name: 'Crunchyroll', domain: 'crunchyroll.com', url: 'https://help.crunchyroll.com/hc/en-us/articles/17931128982164', steps: ['Check how you are billed', 'Open Membership in your account or billing provider', 'Cancel and confirm'] },
	{ aliases: ['amc plus', 'amcplus'], name: 'AMC+', domain: 'amcplus.com', url: 'https://support.amcplus.com/en/support/solutions/articles/11000123324-how-do-i-cancel-a-subscription-made-directly-at-amcplus-com-', steps: ['Sign in on a computer browser', 'Select Cancel', 'Confirm'] },
	{ aliases: ['starz'], name: 'Starz', domain: 'starz.com', url: 'https://m.starz.com/articles/how-do-i-cancel-my-starz-subscription', steps: ['Sign in at starz.com and open your account', 'Cancel the subscription', 'Confirm'], note: 'If billed by a partner, cancel with that provider.' },
	{ aliases: ['philo'], name: 'Philo', domain: 'philo.com', url: 'https://www.philo.com/player/user/account', steps: ['Open your profile → Account', 'Select Cancel my subscription', 'Select Complete cancellation'] },
	{ aliases: ['directv stream', 'directvstream'], name: 'DirecTV Stream', domain: 'directv.com', url: 'https://www.directv.com/legal/directv-stream-cancellation-policy/', steps: ['Sign in and open Manage my TV Subscription', 'Choose Cancel my subscription', 'Follow the prompts'] },
	// Music and audio
	{ aliases: ['spotify'], name: 'Spotify', domain: 'spotify.com', url: 'https://www.spotify.com/account/subscription/', steps: ['Sign in to your account page', 'Select Manage your plan', 'Select Cancel subscription'], note: 'Plans bundled by a mobile or internet provider are cancelled with them.' },
	{ aliases: ['apple music'], name: 'Apple Music', domain: 'apple.com', url: 'https://account.apple.com/account/manage/section/subscriptions', steps: ['Sign in to your Apple Account', 'Select Apple Music', 'Choose Cancel Subscription'] },
	{ aliases: ['pandora'], name: 'Pandora', domain: 'pandora.com', url: 'https://help.pandora.com/s/article/Cancel-your-Subscription-1519949295562', steps: ['Sign in on the Pandora website', 'Open Settings → Subscriptions', 'Select Switch Plans, then Cancel Subscription'] },
	{ aliases: ['tidal com'], exact: ['tidal', 'tidal music'], name: 'TIDAL', domain: 'tidal.com', url: 'https://account.tidal.com', steps: ['Sign in and open Subscription', 'Select Cancel Subscription', 'Confirm'] },
	{ aliases: ['siriusxm', 'sirius xm', 'sxm'], name: 'SiriusXM', domain: 'siriusxm.com', url: 'https://www.siriusxm.com/help/manage-or-cancel-service', phone: '866-635-8641', steps: ['Sign in and open Subscriptions in the Online Account Center', 'Or use the chat or phone option on the help page', 'Ask for written confirmation'], note: 'Usually requires chat or phone; expect retention offers.' },
	{ aliases: ['audible'], name: 'Audible', domain: 'audible.com', url: 'https://www.audible.com/help/article/cancel-membership', steps: ['Sign in on the Audible website', 'Open Account Details', 'Select Cancel membership and follow the prompts'], note: 'Unused credits are lost when the membership ends.' },
	{ aliases: ['amazon music'], name: 'Amazon Music Unlimited', domain: 'amazon.com', url: 'https://www.amazon.com/music/settings', steps: ['Open Amazon Music Settings', 'Find Amazon Music Unlimited', 'Choose to cancel and confirm'] },
	// News and reading
	{ aliases: ['new york times', 'nytimes', 'ny times', 'nytimescom'], exact: ['nyt'], name: 'The New York Times', domain: 'nytimes.com', url: 'https://help.nytimes.com/', steps: ['Sign in and open your account', 'Choose to cancel, or contact Customer Care by chat or phone', 'Keep the confirmation email'], note: 'Some subscribers must cancel by chat or phone.' },
	{ aliases: ['wall street journal', 'wsj', 'wsjcom', 'dow jones'], name: 'The Wall Street Journal', domain: 'wsj.com', url: 'https://customercenter.wsj.com/', steps: ['Sign in to the Customer Center', 'Open your subscription and choose Cancel', 'If there is no cancel option, call or chat'], note: 'Online cancellation is not offered in every region.' },
	{ aliases: ['washington post', 'washpost', 'washingtonpost'], name: 'The Washington Post', domain: 'washingtonpost.com', url: 'https://helpcenter.washingtonpost.com/hc/en-us/articles/360000177571-how-to-cancel-your-digital-only-subscription', steps: ['Sign in and open your subscription under My Post', 'Select the cancel link', 'Continue past offers and confirm'] },
	{ aliases: ['the atlantic', 'theatlantic'], exact: ['atlantic'], name: 'The Atlantic', domain: 'theatlantic.com', url: 'https://support.theatlantic.com/', steps: ['Sign in to your account', 'Open your subscription', 'Choose to cancel and confirm'] },
	{ aliases: ['the economist'], exact: ['economist'], name: 'The Economist', domain: 'economist.com', url: 'https://myaccount.economist.com/', steps: ['Sign in and open My subscription', 'Select Manage subscription', 'Cancel, or contact support by chat or phone'] },
	{ aliases: ['the new yorker'], exact: ['new yorker'], name: 'The New Yorker', domain: 'newyorker.com', url: 'https://www.newyorker.com/', steps: ['Sign in and open your account', 'Open your subscription', 'Cancel, or contact Customer Care'] },
	{ aliases: ['medium com'], exact: ['medium'], name: 'Medium', domain: 'medium.com', url: 'https://help.medium.com/hc/en-us/articles/360033418214', steps: ['Open Settings on desktop', 'Scroll to the Membership section', 'Select Cancel your membership'] },
	{ aliases: ['substack'], name: 'Substack', domain: 'substack.com', url: 'https://substack.com/settings', steps: ['Under Subscriptions, select the publication', 'Use the cancel link on its manage page', 'Repeat for each paid publication'] },
	{ aliases: ['kindle unlimited', 'kindle unltd'], name: 'Kindle Unlimited', domain: 'amazon.com', url: 'https://www.amazon.com/yourmembershipsandsubscriptions', steps: ['Open Kindle Unlimited under Memberships & Subscriptions', 'Select Cancel', 'Confirm'] },
	{ aliases: ['scribd', 'everand'], name: 'Everand / Scribd', domain: 'scribd.com', url: 'https://support.scribd.com/hc/en-us/articles/46929149941396-How-to-cancel-your-Everand-subscription', steps: ['Sign in and open Your account', 'Select cancel in the Subscription section', 'Check for the confirmation email'] },
	{ aliases: ['bloomberg'], name: 'Bloomberg', domain: 'bloomberg.com', url: 'https://www.bloomberg.com/help/question/cancellation-refund-policy/', steps: ['Sign in and open the Subscription tab of your account', 'Choose to cancel', 'Confirm'] },
	{ aliases: ['financial times', 'ftcom'], name: 'Financial Times', domain: 'ft.com', url: 'https://help.ft.com/', steps: ['Sign in and open your subscription settings', 'Choose to cancel', 'If there is no option, contact FT customer support'] },
	// Software and cloud
	{ aliases: ['adobe'], name: 'Adobe', domain: 'adobe.com', url: 'https://account.adobe.com/plans', steps: ['Sign in and select Manage plan', 'Choose Cancel your plan', 'Review any fee, then confirm'], note: 'Annual plans billed monthly can carry an early termination fee after 14 days.' },
	{ aliases: ['microsoft 365', 'office 365', 'microsoft365', 'msft 365'], name: 'Microsoft 365', domain: 'microsoft.com', url: 'https://account.microsoft.com/services', steps: ['Sign in with the account that bought the plan', 'Select Manage on the subscription', 'Turn off recurring billing or cancel'] },
	{ aliases: ['google one', 'google storage'], name: 'Google One', domain: 'google.com', url: 'https://one.google.com/settings', steps: ['Select Cancel membership', 'Confirm'], note: 'Storage over the free limit must be freed up after the plan ends.' },
	{ aliases: ['icloud', 'apple icloud'], name: 'iCloud+', domain: 'apple.com', url: 'https://support.apple.com/en-us/HT207594', steps: ['On iPhone, open Settings → your name → Subscriptions', 'Tap iCloud+', 'Tap Cancel Subscription'] },
	{ aliases: ['dropbox'], name: 'Dropbox', domain: 'dropbox.com', url: 'https://www.dropbox.com/account/plan', steps: ['Sign in and open your plan', 'Select Cancel plan', 'Choose a reason and confirm'] },
	{ aliases: ['evernote'], name: 'Evernote', domain: 'evernote.com', url: 'https://help.evernote.com/hc/en-us/articles/29112239178515-How-to-Cancel-Your-Evernote-Subscription-and-Stop-Auto-Renewals', steps: ['Open Account Settings → Billing on the web', 'Select Cancel your Evernote subscription', 'Give a reason and confirm'] },
	{ aliases: ['notion so', 'notion labs'], exact: ['notion'], name: 'Notion', domain: 'notion.so', url: 'https://www.notion.com/help/plan-downgrade', steps: ['Open Settings → Billing', 'Select Change plan', 'Choose Free and confirm'] },
	{ aliases: ['1password', 'agilebits'], name: '1Password', domain: '1password.com', url: 'https://support.1password.com/manage-subscription/', steps: ['Sign in at 1password.com and open Billing', 'Select Cancel subscription', 'Confirm'] },
	{ aliases: ['lastpass'], name: 'LastPass', domain: 'lastpass.com', url: 'https://support.lastpass.com/s/document-item?language=en_US&bundleId=lastpass&topicId=LastPass%2Fcancel-premium-plan.html', steps: ['Open Account settings → My Account', 'Select Cancel Auto-Renewal', 'Check for the confirmation email'] },
	{ aliases: ['dashlane'], name: 'Dashlane', domain: 'dashlane.com', url: 'https://support.dashlane.com/hc/articles/12247552144786', steps: ['Sign in to Dashlane on the web', 'Open your subscription and cancel', 'Confirm'] },
	{ aliases: ['nordvpn', 'nord vpn'], name: 'NordVPN', domain: 'nordvpn.com', url: 'https://support.nordvpn.com/hc/en-us/articles/19556844985489', steps: ['Sign in and open Billing', 'Select Cancel next to auto-renewal', 'Confirm'], note: 'Cancelling auto-renewal does not refund past charges.' },
	{ aliases: ['expressvpn', 'express vpn'], name: 'ExpressVPN', domain: 'expressvpn.com', url: 'https://www.expressvpn.com/support/troubleshooting/cancel-expressvpn-subscription', steps: ['Sign in to your account and open Subscription', 'Select Manage Subscription Settings', 'Turn off auto-renewal'] },
	{ aliases: ['surfshark'], name: 'Surfshark', domain: 'surfshark.com', url: 'https://support.surfshark.com/hc/en-us/articles/360003069694', steps: ['Sign in and open Subscription → Payments', 'Select Cancel auto-renewal', 'Contact support if the option is missing'] },
	{ aliases: ['canva'], name: 'Canva', domain: 'canva.com', url: 'https://www.canva.com/help/cancel-canva-plan/', steps: ['Open the profile menu → Settings', 'Select Cancel subscription on your plan', 'Confirm'] },
	{ aliases: ['grammarly'], name: 'Grammarly', domain: 'grammarly.com', url: 'https://account.grammarly.com/subscription', steps: ['Sign in and open Subscription', 'Select Cancel Subscription', 'Choose a reason and confirm'] },
	{ aliases: ['github'], name: 'GitHub', domain: 'github.com', url: 'https://github.com/account/billing', steps: ['Open your plan or the GitHub Copilot section in billing', 'Select Manage subscription', 'Select Cancel and confirm'] },
	{ aliases: ['openai', 'chatgpt'], name: 'ChatGPT', domain: 'openai.com', url: 'https://help.openai.com/en/articles/7232927', steps: ['At chatgpt.com, open Settings → Billing', 'Under Cancel plan, select Cancel', 'Confirm'], note: 'Cancel at least 24 hours before the next billing date.' },
	{ aliases: ['anthropic', 'claude ai', 'claude pro'], exact: ['claude'], name: 'Claude', domain: 'anthropic.com', url: 'https://support.claude.com/en/articles/8325617', steps: ['At claude.ai, open Settings → Billing', 'Select Cancel', 'Confirm'], note: 'Cancel at least 24 hours before the next billing date.' },
	{ aliases: ['midjourney'], name: 'Midjourney', domain: 'midjourney.com', url: 'https://docs.midjourney.com/hc/en-us/articles/25384024738573', steps: ['Sign in and open Manage Subscription', 'Select Cancel Plan', 'Confirm'] },
	{ aliases: ['zoom us', 'zoom video', 'zoom com'], exact: ['zoom'], name: 'Zoom', domain: 'zoom.us', url: 'https://zoom.us/billing', steps: ['Sign in and open Billing → Current Plans', 'Select Cancel Subscription', 'Confirm'] },
	{ aliases: ['slack technologies'], exact: ['slack'], name: 'Slack', domain: 'slack.com', url: 'https://slack.com/help/articles/48764458651795-Change-or-cancel-your-paid-Slack-plan', steps: ['As a Workspace Owner, open Manage billing', 'Select Change plan details', 'Choose the free plan and confirm'] },
	{ aliases: ['linkedin'], name: 'LinkedIn Premium', domain: 'linkedin.com', url: 'https://www.linkedin.com/help/billing/answer/a545578', steps: ['Sign in on a desktop browser', 'Open Premium features → Manage subscription', 'Select Cancel subscription and confirm'] },
	{ aliases: ['squarespace'], name: 'Squarespace', domain: 'squarespace.com', url: 'https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription', steps: ['Open the Billing panel', 'Open the subscription', 'Select Cancel subscription and confirm'], note: 'Domains and email are cancelled separately.' },
	{ aliases: ['wix', 'wixcom'], name: 'Wix', domain: 'wix.com', url: 'https://support.wix.com/en/article/canceling-a-wix-premium-plan', steps: ['Open Premium Subscriptions on desktop', 'Select More Actions → Cancel Plan', 'Select Cancel Now'], note: 'Domains and business email are cancelled separately.' },
	{ aliases: ['godaddy', 'go daddy'], name: 'GoDaddy', domain: 'godaddy.com', url: 'https://www.godaddy.com/help/cancel-a-subscription-for-my-godaddy-product-20008', steps: ['Open Renewals & Billing → Manage Subscriptions', 'Choose the product', 'Select Cancel Plan'], note: 'Product data is deleted when the term ends.' },
	{ aliases: ['backblaze'], name: 'Backblaze', domain: 'backblaze.com', url: 'https://help.backblaze.com/hc/en-us/articles/217665728-Canceling-and-Deleting-a-Backblaze-Account', steps: ['Sign in and delete each backup under Preferences', 'Delete the unused license under Overview'], note: 'Deleting backups is permanent; support cannot cancel for you.' },
	{ aliases: ['todoist', 'doist'], name: 'Todoist', domain: 'todoist.com', url: 'https://www.todoist.com/help/articles/cancel-a-todoist-subscription-08AmJLVkC', steps: ['On web or desktop, open Settings → Subscription', 'Select Cancel plan', 'Confirm'] },
	{ aliases: ['duolingo'], name: 'Duolingo', domain: 'duolingo.com', url: 'https://www.duolingo.com/help/12/cancel-my-super-duolingo-subscription', steps: ['On desktop, open Settings → Super Duolingo', 'Choose Cancel subscription', 'Confirm'], note: 'App purchases are cancelled through Apple or Google Play.' },
	{ aliases: ['zapier'], name: 'Zapier', domain: 'zapier.com', url: 'https://help.zapier.com/hc/en-us/articles/44507749747341-Cancel-your-Zapier-plan', steps: ['Open Billing and usage', 'Select Manage', 'Select the Free plan'] },
	{ aliases: ['figma'], name: 'Figma', domain: 'figma.com', url: 'https://help.figma.com/hc/en-us/articles/360046216313-Upgrade-or-downgrade-your-plan', steps: ['Open Admin → Settings → Plan', 'Select Cancel plan', 'Confirm'] },
	{ aliases: ['jetbrains'], name: 'JetBrains', domain: 'jetbrains.com', url: 'https://sales.jetbrains.com/hc/en-gb/articles/16269809436690-Cancel-a-personal-subscription', steps: ['Sign in to your JetBrains Account', 'Select Cancel subscription on the license', 'Confirm'] },
	{ aliases: ['cursor ai', 'anysphere', 'cursor com'], exact: ['cursor'], name: 'Cursor', domain: 'cursor.com', url: 'https://cursor.com/dashboard', steps: ['Open Billing and Invoices → Manage Subscription', 'Select Cancel subscription', 'Confirm'] },
	{ aliases: ['perplexity'], name: 'Perplexity', domain: 'perplexity.ai', url: 'https://www.perplexity.ai/help-center/en/articles/10354283-canceling-a-subscription', steps: ['Open Account settings', 'Under Your subscription, select Manage', 'Choose Cancel subscription'] },
	// Fitness and wellness
	{ aliases: ['planet fitness', 'planet fit'], name: 'Planet Fitness', domain: 'planetfitness.com', url: 'https://www.planetfitness.com/about-planet-fitness/customer-service/membership-faqs', steps: ['Cancel in person at your home club, or mail a signed letter to it', 'Cancel at least 7 days before the next billing date', 'Keep proof of delivery'], note: 'Online cancellation varies by location; minimum-term plans can carry a fee.' },
	{ aliases: ['la fitness', 'lafitness'], name: 'LA Fitness', domain: 'lafitness.com', url: 'https://www.lafitness.com/Pages/MembershipQuestions.aspx', steps: ['Cancel in your online account, or mail written notice', 'Mail to P.O. Box 54170, Irvine, CA 92619', 'Send by certified mail at least 5 business days before billing'], note: 'Cancelling within an initial term may trigger a fee.' },
	{ aliases: ['equinox fitness', 'equinox club'], exact: ['equinox'], name: 'Equinox', domain: 'equinox.com', url: 'https://www.equinox.com/faq', steps: ['Email Cancellations@Equinox.com or see a club manager', 'Or cancel by mail, phone or your online account', 'Keep written confirmation'], note: 'Notice periods vary by state; check your membership agreement.' },
	{ aliases: ['anytime fitness'], name: 'Anytime Fitness', domain: 'anytimefitness.com', url: 'https://www.anytimefitness.com', steps: ['Open your home club page', 'Choose Cancel your membership and send the form', 'Confirm the final billing date with the club'], note: 'Notice periods and fees depend on your agreement.' },
	{ aliases: ['crunch fitness', 'crunch fit', 'crunch gym'], exact: ['crunch'], name: 'Crunch Fitness', domain: 'crunch.com', url: 'https://www.crunch.com/faq', steps: ['Check Manage Membership in the member portal', 'If not offered, call or visit your home club', 'Ask for written confirmation'] },
	{ aliases: ['orangetheory', 'orange theory'], name: 'Orangetheory', domain: 'orangetheory.com', url: 'https://www.orangetheory.com/en-us/app-faq', steps: ['Contact or visit your home studio', 'Ask to cancel your membership', 'Get the final billing date in writing'], note: 'Month-to-month plans require 30 days notice.' },
	{ aliases: ['classpass'], name: 'ClassPass', domain: 'classpass.com', url: 'https://help.classpass.com/hc/en-us/articles/204578119-How-do-I-cancel-my-ClassPass-membership', steps: ['Open Settings', 'Select Cancel your membership', 'Follow the prompts'], note: 'Cancel 48 hours before the renewal date.' },
	{ aliases: ['peloton'], name: 'Peloton', domain: 'onepeloton.com', url: 'https://support.onepeloton.com/s/article/Peloton-Membership-How-to-Manage-Your-All-Access-Membership?language=en_US', steps: ['Sign in and open your membership', 'Select Cancel membership', 'Confirm'], note: 'App store purchases are cancelled through Apple or Google.' },
	{ aliases: ['strava'], name: 'Strava', domain: 'strava.com', url: 'https://www.strava.com/account', steps: ['Open your profile menu → Settings → My Account', 'Select Cancel Subscription', 'Confirm'] },
	{ aliases: ['calm com'], exact: ['calm'], name: 'Calm', domain: 'calm.com', url: 'https://support.calm.com/hc/en-us/articles/115002473607-How-to-cancel-my-subscription', steps: ['Sign in at calm.com and open your profile', 'Select Settings → Manage Subscription', 'Select Cancel Subscription'] },
	{ aliases: ['headspace'], name: 'Headspace', domain: 'headspace.com', url: 'https://www.headspace.com/subscription/manage', steps: ['Sign in from a web browser', 'Select Cancel Membership', 'Confirm'] },
	{ aliases: ['noom'], name: 'Noom', domain: 'noom.com', url: 'https://www.noom.com/support/faqs/subscription-and-billing/2025/10/how-to-cancel-your-noom-subscription-or-trial/', steps: ['Sign in to the Subscription Portal', 'Select Cancel Subscription', 'Follow the prompts'] },
	{ aliases: ['weightwatchers', 'weight watchers', 'ww international'], exact: ['ww'], name: 'WeightWatchers', domain: 'weightwatchers.com', url: 'https://www.weightwatchers.com/cancellation', steps: ['Sign in and open account settings', 'Choose Cancel Membership', 'Keep the confirmation'] },
	{ aliases: ['myfitnesspal'], name: 'MyFitnessPal', domain: 'myfitnesspal.com', url: 'https://support.myfitnesspal.com/hc/en-us/articles/360032625371-How-to-cancel-your-Premium-subscription-renewal', steps: ['On the website, open Settings → Subscription Settings', 'Switch Auto-Renewal off'], note: 'Cancel on the platform where you paid.' },
	{ aliases: ['whoop'], name: 'WHOOP', domain: 'whoop.com', url: 'https://app.whoop.com', steps: ['Sign in and open the Membership tab', 'Select Cancel Your Membership', 'Confirm'] },
	{ aliases: ['ouraring', 'oura ring'], exact: ['oura'], name: 'Oura', domain: 'ouraring.com', url: 'https://support.ouraring.com/hc/en-us/articles/4409086524819-Oura-Membership', steps: ['In the Oura app, open Settings → Account', 'Select Manage membership', 'Cancel and confirm'] },
	// Shopping, delivery and food
	{ aliases: ['amazon prime', 'amzn prime'], name: 'Amazon Prime', domain: 'amazon.com', url: 'https://www.amazon.com/mm/pipeline/cancellation', steps: ['Sign in to Amazon', 'Open Prime → Manage membership', 'Select End membership and continue to the final confirmation'] },
	{ aliases: ['prime video', 'amazon prime video'], name: 'Prime Video', domain: 'amazon.com', url: 'https://www.amazon.com/yourmembershipsandsubscriptions', steps: ['Find Prime Video or the channel in your subscriptions', 'Choose to cancel it', 'Confirm'], note: 'Video channels are cancelled individually.' },
	{ aliases: ['walmart plus', 'walmartplus', 'walmart membership'], name: 'Walmart+', domain: 'walmart.com', url: 'https://www.walmart.com/plus', steps: ['Open Account → Walmart+', 'Select Manage membership', 'Select Cancel membership and confirm'] },
	{ aliases: ['costco membership', 'costco member', 'costco renewal', 'costco annual'], name: 'Costco', domain: 'costco.com', url: 'https://www.costco.com', steps: ['Visit a warehouse membership counter, or call member services', 'Ask to cancel and refund the fee', 'Turn off auto renewal'], note: 'Cancellation is not available online.' },
	{ aliases: ['sams club membership', 'sams membership', 'samsclub membership'], name: "Sam's Club", domain: 'samsclub.com', url: 'https://help.samsclub.com/app/answers/detail/a_id/2563/~/how-to-cancel-sams-club-membership', steps: ['Visit a Member Service Desk, or call', 'Ask to cancel the membership', 'Turn off auto renew under Account → Manage Membership'] },
	{ aliases: ['instacart plus', 'instacartplus', 'instacart express', 'instacart membership', 'instacart subscription'], name: 'Instacart+', domain: 'instacart.com', url: 'https://www.instacart.com/help/section/360007797952/4408784716820', steps: ['Open Your Instacart+ membership', 'Under Manage your membership, select Cancel membership', 'Continue and confirm'] },
	{ aliases: ['dashpass', 'doordashdashpass'], name: 'DoorDash DashPass', domain: 'doordash.com', url: 'https://help.doordash.com/en-us/consumers/article/how-do-i-cancel-my-dashpass-subscription', steps: ['Open your account and select Manage DashPass', 'Select End Subscription', 'Confirm'], note: 'Cancel at least 1 day before renewal.' },
	{ aliases: ['uber one', 'uberone'], name: 'Uber One', domain: 'uber.com', url: 'https://help.uber.com/en/riders/article/how-do-i-cancel-my-uber-one-membership?nodeId=2748c138-d8b9-49a7-b6ee-3e2bb07bae28', steps: ['In the Uber app, open Account → Uber One', 'Select Manage Membership', 'Select End Membership'], note: 'Cancel at least 48 hours before the billing day.' },
	{ aliases: ['grubhub plus', 'grubhubplus'], name: 'Grubhub+', domain: 'grubhub.com', url: 'https://www.grubhub.com/plus', steps: ['Sign in and open your Grubhub+ membership settings', 'Choose to cancel', 'Confirm'], note: 'Memberships from a bundle are managed with that provider.' },
	{ aliases: ['hellofresh', 'hello fresh'], name: 'HelloFresh', domain: 'hellofresh.com', url: 'https://www.hellofresh.com/about/how-to-cancel-hellofresh-subscription', steps: ['Open Account Settings → Plan settings', 'Select Cancel Plan under Status', 'Confirm'], note: 'Cancel 5 days before the next delivery.' },
	{ aliases: ['blue apron', 'blueapron'], name: 'Blue Apron', domain: 'blueapron.com', url: 'https://support.blueapron.com/hc/en-us/articles/203146687-How-do-I-cancel-my-account', steps: ['Open Plan Settings → Edit → Pause/Cancel Subscription', 'Use the cancel link at the bottom', 'For Blue Apron+, open Account → Blue Apron+ to cancel'] },
	{ aliases: ['home chef', 'homechef'], name: 'Home Chef', domain: 'homechef.com', url: 'https://support.homechef.com/hc/en-us/articles/210097853-How-do-I-cancel-my-subscription', steps: ['Open Account → Account Settings', 'Follow the pause/cancel steps to the confirmation screen', 'Check for the confirmation email'], note: 'Deadline is Friday noon CT the week before delivery.' },
	{ aliases: ['factor75', 'factor meals'], exact: ['factor'], name: 'Factor', domain: 'factor75.com', url: 'https://www.factor75.com', steps: ['Sign in and open Your Settings', 'Scroll to the Meals section', 'Select Cancel Subscription'], note: 'Changes must be made before the weekly cutoff.' },
	{ aliases: ['chewy', 'chewycom'], name: 'Chewy Autoship', domain: 'chewy.com', url: 'https://www.chewy.com/app/content/ans-terms', steps: ['Open Manage Autoship in your account', 'Select Cancel This Autoship', 'Repeat for each Autoship order'] },
	{ aliases: ['dollar shave club', 'dollarshaveclub'], name: 'Dollar Shave Club', domain: 'dollarshaveclub.com', url: 'https://ask.dollarshaveclub.com/en-US/how-do-i-cancel-my-subscription-192379', steps: ['Open your Account page → Subscriptions', 'Select Unsubscribe on each subscription', 'Choose a reason'] },
	{ aliases: ['barkbox', 'bark box'], name: 'BarkBox', domain: 'bark.co', url: 'https://bark.co/pages/subscriptions', steps: ['Sign in and select Manage Subscription', 'Cancel, or contact the support team', 'Check the final box date'], note: 'Multi-month plans run to the end of the term.' },
	{ aliases: ['stitch fix', 'stitchfix'], name: 'Stitch Fix', domain: 'stitchfix.com', url: 'https://support.stitchfix.com/support/solutions/articles/153000250589-how-to-stop-receiving-automatic-fix-deliveries', steps: ['Open your profile → Fix frequency', 'Select Manage Fix frequency', 'Cancel automatic shipments and confirm'] },
	{ aliases: ['fabfitfun'], name: 'FabFitFun', domain: 'fabfitfun.com', url: 'https://fabfitfun.com/concierge/', steps: ['Open My Account → Manage Membership', 'Select Cancel Subscription', 'Confirm before the next bill date'] },
	{ aliases: ['ipsy', 'boxycharm'], name: 'IPSY', domain: 'ipsy.com', url: 'https://help.ipsy.com/hc/en-us/articles/4405740810007-How-do-I-cancel-my-IPSY-subscription', steps: ['Open Manage Account → Your Subscriptions', 'Expand the subscription', 'Select Cancel Subscription'], note: 'Cancel by the 25th to stop the next month.' },
	// Gaming and social
	{ aliases: ['xbox game pass', 'game pass', 'xbox'], name: 'Xbox Game Pass', domain: 'xbox.com', url: 'https://account.microsoft.com/services', steps: ['Sign in with the account that holds the subscription', 'Select Manage on Game Pass', 'Cancel or turn off recurring billing'] },
	{ aliases: ['playstation plus', 'playstation network', 'playstationnetwork', 'playstation', 'ps plus'], name: 'PlayStation Plus', domain: 'playstation.com', url: 'https://www.playstation.com/en-us/support/subscriptions/cancel-playstation-plus/', steps: ['Sign in to Account Management → Subscription', 'Select Cancel Subscription next to PlayStation Plus', 'Confirm'] },
	{ aliases: ['nintendo'], name: 'Nintendo Switch Online', domain: 'nintendo.com', url: 'https://accounts.nintendo.com', steps: ['Sign in and open Nintendo Switch Online', 'Turn off automatic renewal'], note: 'Turn off renewal at least 48 hours before expiry.' },
	{ aliases: ['ea play'], name: 'EA Play', domain: 'ea.com', url: 'https://help.ea.com/en/help/ea-play/cancel-ea-play/', steps: ['Cancel from your EA Account on PC', 'On console, turn off auto-renew under Subscriptions'], note: 'Steam, Epic and console purchases are cancelled there.' },
	{ aliases: ['twitch', 'twitchinter'], name: 'Twitch', domain: 'twitch.tv', url: 'https://www.twitch.tv/subscriptions', steps: ['Open the settings cog on the subscription', 'Select Don’t Renew', 'Select Don’t Renew again to confirm'] },
	{ aliases: ['discord'], name: 'Discord Nitro', domain: 'discord.com', url: 'https://support.discord.com/hc/articles/19580873036695', steps: ['Open User Settings → Subscriptions', 'Select Cancel on the Nitro banner', 'Follow the prompts'] },
	{ aliases: ['roblox'], name: 'Roblox', domain: 'roblox.com', url: 'https://en.help.roblox.com/hc/en-us/articles/360024256251-Roblox-Premium-Membership', steps: ['Open Settings → Subscriptions', 'Select Cancel Renewal', 'Confirm'] },
	{ aliases: ['x premium', 'twitter'], exact: ['x corp'], name: 'X Premium', domain: 'x.com', url: 'https://x.com/settings/subscription', steps: ['Open Premium subscription settings', 'Cancel the plan and confirm'], note: 'App purchases are cancelled through Apple or Google.' },
	{ aliases: ['snapchat', 'snap inc'], name: 'Snapchat+', domain: 'snapchat.com', url: 'https://help.snapchat.com/hc/en-us/articles/8098571884948-How-do-I-cancel-my-subscription-to-Snapchat-or-Memories', steps: ['For web purchases, open My Subscription on accounts.snapchat.com', 'For app purchases, cancel in Apple or Google settings'] },
	{ aliases: ['telegram'], name: 'Telegram Premium', domain: 'telegram.org', url: 'https://telegram.org/faq_premium', steps: ['Use the provider you subscribed through', 'In @PremiumBot, send /stop', 'Or cancel in Apple or Google subscriptions'] },
	{ aliases: ['patreon'], name: 'Patreon', domain: 'patreon.com', url: 'https://www.patreon.com/settings/memberships', steps: ['Open the membership and select View details', 'Select Cancel membership and confirm', 'Repeat for each creator'] },
	// Dating
	{ aliases: ['tinder com', 'tinder gold', 'tinder plus'], exact: ['tinder'], name: 'Tinder', domain: 'tinder.com', url: 'https://www.help.tinder.com/hc/en-us/articles/115003554466', steps: ['Check where you bought the subscription', 'On Tinder.com, select Cancel Subscription'], note: 'Deleting the app does not cancel.' },
	{ aliases: ['bumble com', 'bumble premium'], exact: ['bumble'], name: 'Bumble', domain: 'bumble.com', url: 'https://support.bumble.com/hc/en-us/articles/28534541366045', steps: ['Open your profile → Subscription details', 'Select Manage your subscription', 'Cancel and confirm'], note: 'Deleting the app does not cancel.' },
	{ aliases: ['hinge app', 'hinge co'], exact: ['hinge'], name: 'Hinge', domain: 'hinge.co', url: 'https://help.hinge.co/hc/en-us/articles/36311108859411-Adjusting-or-Canceling-Your-Subscription', steps: ['Open Settings in the app', 'Select Cancel Subscription', 'For app store purchases, cancel with Apple or Google'] },
	{ aliases: ['match com', 'matchcom'], exact: ['match'], name: 'Match', domain: 'match.com', url: 'https://help.match.com/hc/en-us/articles/6077124196891-Canceling-a-Match-Subscription', steps: ['Open Account Settings → Manage Subscription', 'Cancel the subscription and any add-ons'] },
	// Finance, identity and membership
	{ aliases: ['experian'], name: 'Experian', domain: 'experian.com', url: 'https://www.experian.com/help/how-to-cancel-experian-membership.html', steps: ['Sign in to membership settings', 'Switch from the paid plan to the free membership', 'Or call using the number on the contact page'] },
	{ aliases: ['lifelock', 'norton lifelock', 'nortonlifelock'], exact: ['norton'], name: 'Norton / LifeLock', domain: 'norton.com', url: 'https://support.norton.com/sp/en/us/home/current/solutions/kb20100113164023EN', steps: ['Sign in and open My Subscriptions', 'Select Cancel Renewal or Manage Subscriptions', 'Follow the prompts'] },
	{ aliases: ['ynab', 'you need a budget'], name: 'YNAB', domain: 'ynab.com', url: 'https://www.ynab.com/cancellation', steps: ['Open account settings', 'Cancel the subscription', 'Or email help@ynab.com'] },
	{ aliases: ['monarch money', 'monarchmoney'], name: 'Monarch', domain: 'monarch.com', url: 'https://help.monarch.com/hc/en-us/articles/22342836013204-Canceling-Your-Subscription', steps: ['Open Settings → Billing', 'Select Manage subscription', 'Cancel at the bottom of the window'] },
	{ aliases: ['rocket money', 'rocketmoney', 'truebill'], name: 'Rocket Money', domain: 'rocketmoney.com', url: 'https://app.rocketmoney.com/cancel-premium', steps: ['Enter your account email and verify it', 'Cancel Premium and confirm'] },
	{ aliases: ['aaa membership', 'aaa dues', 'aaa renewal'], exact: ['aaa'], name: 'AAA', domain: 'aaa.com', url: 'https://cluballiance.aaa.com/the-extra-mile/series/why-aaa/how-to-cancel-my-aaa-membership-in-3-easy-steps', steps: ['Call or visit your regional AAA club', 'Ask to cancel and turn off automatic renewal'], note: 'Process and refunds differ by regional club.' },
	// Home and security
	{ aliases: ['ring protect', 'ring plan', 'ringcom'], exact: ['ring'], name: 'Ring', domain: 'ring.com', url: 'https://ring.com/support/articles/468y0/Canceling-your-Ring-plan', steps: ['Sign in at ring.com and open your plan', 'Select Cancel Plan', 'Choose when it ends and confirm'], note: 'Saved recordings are deleted when the plan ends.' },
	{ aliases: ['nest aware', 'google home premium'], name: 'Google Home Premium (Nest Aware)', domain: 'google.com', url: 'https://support.google.com/store/answer/11264766', steps: ['Open your Google Store subscriptions', 'Select the plan', 'Select Cancel subscription'] },
	{ aliases: ['simplisafe', 'simpli safe'], name: 'SimpliSafe', domain: 'simplisafe.com', url: 'https://support.simplisafe.com/articles/account-billing/how-do-i-change-my-monitoring-plan', steps: ['Contact SimpliSafe by chat or phone as the account owner', 'Have your Safe Word ready', 'Keep the confirmation email'] },
	{ aliases: ['adt security', 'adt llc'], exact: ['adt'], name: 'ADT', domain: 'adt.com', url: 'https://help.adt.com/article/How-Do-I-Cancel-My-ADT-Monitoring', steps: ['Check MyADT or ADT+ under subscriptions', 'Otherwise call ADT', 'Confirm the effective date and any fee'], note: 'Ending a contract early can carry a fee; email is not accepted.' },
	{ aliases: ['tesla premium connectivity', 'tesla connectivity', 'tesla subscription'], name: 'Tesla Premium Connectivity', domain: 'tesla.com', url: 'https://www.tesla.com/support/connectivity', steps: ['In the Tesla app, open Upgrades → Manage', 'Find Premium Connectivity and select Manage', 'Select Cancel Subscription'] },
	// Learning
	{ aliases: ['masterclass'], name: 'MasterClass', domain: 'masterclass.com', url: 'https://www.masterclass.com/help-center/masterclass/answers/canceling-your-subscription-renewal--id--M2McWBvNTh-WNRR6llmkAw', steps: ['Open Settings → Membership', 'Select Cancel Membership', 'Select Cancel Now'] },
	{ aliases: ['coursera'], name: 'Coursera', domain: 'coursera.org', url: 'https://www.coursera.org/my-purchases', steps: ['Open the Subscriptions tab', 'Select Cancel subscription', 'Confirm'] },
	{ aliases: ['skillshare'], name: 'Skillshare', domain: 'skillshare.com', url: 'https://help.skillshare.com/hc/articles/115001701651', steps: ['Open account settings → Membership & Payments', 'Select cancel', 'Confirm'] },
	{ aliases: ['linkedin learning'], name: 'LinkedIn Learning', domain: 'linkedin.com', url: 'https://www.linkedin.com/help/linkedin/answer/71900', steps: ['Sign in on a desktop browser', 'Open Manage subscription', 'Select Cancel subscription'] },
	{ aliases: ['babbel'], name: 'Babbel', domain: 'babbel.com', url: 'https://support.babbel.com/hc/articles/205600298', steps: ['Open your Account Information page', 'Manage the subscription and cancel', 'Confirm'], note: 'Deleting the account or app does not cancel.' },
	{ aliases: ['rosetta stone', 'rosettastone'], name: 'Rosetta Stone', domain: 'rosettastone.com', url: 'https://support.rosettastone.com/cancel-your-subscription/', steps: ['Sign in on a computer and open account settings', 'Select Manage subscription', 'Cancel or turn off Auto Renew'] },
	{ aliases: ['brilliant org'], exact: ['brilliant'], name: 'Brilliant', domain: 'brilliant.org', url: 'https://brilliant.org/help/account-management/how-do-i-cancel-my-brilliant-premium-subscription/', steps: ['Open Subscription Settings', 'Select Manage subscription', 'Cancel and confirm'] },
	{ aliases: ['chegg'], name: 'Chegg', domain: 'chegg.com', url: 'https://www.chegg.com/en/contactus?a=How-do-I-cancel-my-Chegg-Study-subscription---id--LiAlcgGuQN6HnOLVkrpNgw', steps: ['Open My Account → Orders', 'Select Cancel Subscription', 'Confirm'] }
];

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MATCHERS = DIRECTORY.flatMap(({ aliases, exact, ...guide }) => [
	...aliases.map((alias) => ({ alias, guide, re: new RegExp(`(^| )${escapeRe(alias)}( |$)`) })),
	...(exact ?? []).map((alias) => ({ alias, guide, re: new RegExp(`^${escapeRe(alias)}$`) }))
]).sort((a, b) => b.alias.length - a.alias.length);

/** The guide for a merchant, or null. `merchantKey` is the normalised merchant name. */
export function cancelGuide(merchantKey: string): CancelGuide | null {
	const match = MATCHERS.find((m) => m.re.test(merchantKey));
	return match ? { ...match.guide, steps: [...match.guide.steps] } : null;
}
