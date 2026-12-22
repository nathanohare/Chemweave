Under the hood: two list copies in the drawing code are made one item at a time, as a check asks, so a very long list can't overflow the stack.
