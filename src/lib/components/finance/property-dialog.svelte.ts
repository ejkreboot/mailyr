// Opens the property form (PropertyDialog, rendered once by the finance layout) from anywhere.

/** `id` null adds a property. */
export const propertyForm = $state<{ request: { id: string | null } | null }>({ request: null });

export const addProperty = () => (propertyForm.request = { id: null });
export const editProperty = (id: string) => (propertyForm.request = { id });
