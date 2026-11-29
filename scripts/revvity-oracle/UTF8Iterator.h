// Replacement for the UTF8Iterator.h that Glysade wrote for the Revvity ChemDraw library (the
// header was missing from Revvity's release). Glysade's version returns the whole string's
// length from GetUTF8Length() and the next character's position from GetByteIndex(), so
// MakeStringSafe() (CDXObject.cpp) writes every text attribute as a run of its own tails
// ("Chemweave" comes out as "hemweaveemweave..."). ChemDraw's code uses them as the current
// character's length in bytes and its starting byte, which is what this version returns.
// Used only by Chemweave's test harness (scripts/revvity-oracle/).
#ifndef UTF8_ITERATOR_H
#define UTF8_ITERATOR_H

#include <cstdint>
#include <stdexcept>
#include <string>

class UTF8Iterator {
public:
  explicit UTF8Iterator(const std::string &str) : data_(str), start_(0), len_(0), cp_(0) { decode(); }

  /** Bytes in the current character (1 to 4). */
  size_t GetUTF8Length() const { return len_; }
  /** Byte offset of the current character. */
  size_t GetByteIndex() const { return start_; }
  uint32_t GetCharacter() const {
    if (AtEnd()) throw std::out_of_range("UTF8Iterator is at the end of the string");
    return cp_;
  }
  bool AtEnd() const { return start_ >= data_.size(); }

  UTF8Iterator &operator++() {
    if (!AtEnd()) { start_ += len_; decode(); }
    return *this;
  }
  UTF8Iterator operator++(int) {
    UTF8Iterator old = *this;
    ++*this;
    return old;
  }

private:
  void decode() {
    len_ = 0;
    cp_ = 0;
    if (AtEnd()) return;
    const unsigned char b = static_cast<unsigned char>(data_[start_]);
    size_t n;
    if (b < 0x80) { cp_ = b; n = 1; }
    else if ((b & 0xE0) == 0xC0) { cp_ = b & 0x1F; n = 2; }
    else if ((b & 0xF0) == 0xE0) { cp_ = b & 0x0F; n = 3; }
    else if ((b & 0xF8) == 0xF0) { cp_ = b & 0x07; n = 4; }
    else n = 0;
    // a byte that does not start a whole UTF-8 sequence counts as one character of its own value,
    // as ChemDraw's code expects (MakeStringSafe maps such bytes, or drops them)
    bool whole = n > 0 && start_ + n <= data_.size();
    for (size_t k = 1; whole && k < n; ++k) {
      const unsigned char c = static_cast<unsigned char>(data_[start_ + k]);
      if ((c & 0xC0) != 0x80) whole = false;
      else cp_ = (cp_ << 6) | (c & 0x3F);
    }
    if (!whole) { cp_ = b; n = 1; }
    len_ = n;
  }

  const std::string &data_;
  size_t start_, len_;
  uint32_t cp_;
};

#endif
