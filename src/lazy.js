// Code that loads on first use: a function from a module that is imported the first time it's called.
/** A stand-in for a module's function that loads the module the first time it's called. */
export function later(load, name) {
    let got = null;
    const call = async (...args) => {
        got ??= load().catch((err) => { got = null; throw err; });
        return (await got)[name](...args);
    };
    return call;
}
/**
 * Something made the first time it's wanted, from a module loaded then (a window most sessions
 * never open). `get` makes it, or waits for the one being made; `now` is it once made, else null.
 */
export function madeLater(make) {
    let made = null;
    let making = null;
    return {
        get: () => (making ??= make().then((v) => (made = v), (err) => { making = null; throw err; })),
        now: () => made,
    };
}
