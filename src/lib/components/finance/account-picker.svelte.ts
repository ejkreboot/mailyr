// Opens the account chooser (AccountPicker, rendered once by the finance layout) from anywhere.

interface PickerRequest {
	itemId: string;
	institution: string;
	/** Just connected: nothing is added yet, so every account starts ticked. */
	fresh: boolean;
}

export const picker = $state<{ request: PickerRequest | null }>({ request: null });

export function chooseAccounts(itemId: string, institution: string, fresh = false) {
	picker.request = { itemId, institution, fresh };
}
