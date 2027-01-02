<svelte:head><title>Privacy Policy · Mailyr</title></svelte:head>

<main class="prose">
	<h1 class="page-title">Privacy Policy</h1>
	<p class="muted">Effective January 1, 2027</p>
	<p>
		Mailyr is a web application for managing mail, calendars, tasks and personal finances. This policy says what it
		collects, why, where it is kept and how to remove it.
	</p>

	<h2>What is collected</h2>
	<ul>
		<li><strong>Your Mailyr account:</strong> email address, password (held by our authentication provider in hashed form) and the details of your authenticator app for two-step sign-in.</li>
		<li><strong>Connected mailboxes:</strong> the address, and the Google sign-in tokens or IMAP/SMTP password needed to reach it. These are encrypted before they are stored.</li>
		<li><strong>Mail:</strong> a cache of message headers and summaries: sender, recipients, subject, preview snippet, date, folder, read and starred state, whether there are attachments, and mailing list details. Message bodies and attachments are fetched from your provider when you open them and are not stored.</li>
		<li><strong>What you create:</strong> calendar events, subscribed calendar addresses, invitations you add from mail, to-do items, blocked senders and a log of unsubscribe requests.</li>
		<li><strong>Finance, only if you connect a bank:</strong> through Plaid, account names, types and last four digits, balances, and up to 24 months of transactions for the accounts you choose, plus your choices about categories and recurring charges, and a record of your consent. Your bank sign-in goes to Plaid and never reaches Mailyr.</li>
		<li><strong>Real estate, only if you add it:</strong> the name, address and values you enter, value estimates, and which loans are on the property.</li>
	</ul>

	<h2>Google user data</h2>
	<p>
		When you connect a Gmail account, Mailyr asks for your email address and the
		<code class="mono">gmail.modify</code> permission. It uses them to:
	</p>
	<ul>
		<li>identify the mailbox you connected;</li>
		<li>list, search, group and display your mail;</li>
		<li>archive, move, mark, star, trash or report messages when you ask, and move new mail from senders you block to the trash;</li>
		<li>send the messages you write and the unsubscribe emails you approve;</li>
		<li>offer to add meeting invitations to your calendar;</li>
		<li>if you also use Finance, show how much of a subscription merchant's mail you open.</li>
	</ul>
	<p>
		Mailyr's use and transfer to any other app of information received from Google APIs will adhere to the
		<a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
		including the Limited Use requirements. Google user data is not sold, not used for advertising, not used to judge
		creditworthiness, and not used to train artificial intelligence or machine learning models.
	</p>
	<p>
		No person reads your mail or its cached headers unless you agree to it, it is needed to investigate a security
		problem or abuse, or the law requires it.
	</p>

	<h2>Who else handles it</h2>
	<p>Your data is not sold or rented. It passes to others only to run the service or when the law requires it:</p>
	<ul>
		<li><strong>Vercel</strong> hosts the application.</li>
		<li><strong>Supabase</strong> provides sign-in and the database.</li>
		<li><strong>Google</strong> and your other mail providers receive the actions and messages you send to your mailbox.</li>
		<li><strong>Plaid</strong> connects your banks, if you use Finance. See <a href="https://plaid.com/legal/">Plaid's privacy policy</a>.</li>
		<li><strong>RentCast</strong> estimates what a property is worth, only for properties where you turn that on. It receives the property's address and nothing else about you. See <a href="https://www.rentcast.io/privacy">RentCast's privacy policy</a>.</li>
		<li><strong>Google Fonts</strong> serves the typefaces, so your browser contacts Google when pages load.</li>
	</ul>
	<p>
		Unsubscribing sends a request to the address the sender published. Remote images in a message are blocked until
		you choose to load them; loading them contacts the sender's servers.
	</p>

	<h2>Cookies</h2>
	<p>
		Mailyr sets only the cookies needed to keep you signed in and to complete sign-in with connected services. It has
		no advertising or analytics cookies. Plaid may set its own while you connect a bank.
	</p>

	<h2>Security</h2>
	<p>
		The site is served over HTTPS, sign-in requires a second factor, mailbox credentials and bank access tokens are
		encrypted with AES-256-GCM, and database rules limit each user to their own records. No system is perfectly
		secure.
	</p>

	<h2>Keeping and deleting</h2>
	<ul>
		<li>Data is kept while your account is open and the connection it came from is active.</li>
		<li>Disconnecting a mailbox on the Accounts page deletes its stored credentials and cached headers from Mailyr. It deletes nothing at your mail provider. Blocked senders, the unsubscribe log and calendar events stay with your account.</li>
		<li>You can also withdraw Mailyr's access to Gmail in your <a href="https://myaccount.google.com/permissions">Google Account permissions</a>.</li>
		<li>Disconnecting a bank ends the connection at Plaid and deletes its accounts and transactions from Mailyr.</li>
		<li>Removing a property deletes its address and recorded values from Mailyr.</li>
		<li>To delete your Mailyr account and everything in it, or to ask for a copy of your data, write to <a href="mailto:eric@mailyr.io">eric@mailyr.io</a>.</li>
	</ul>

	<h2>Children</h2>
	<p>Mailyr is not meant for anyone under 18.</p>

	<h2>Changes and contact</h2>
	<p>
		Changes are posted on this page with a new effective date. Questions go to
		<a href="mailto:eric@mailyr.io">eric@mailyr.io</a>.
	</p>
</main>
