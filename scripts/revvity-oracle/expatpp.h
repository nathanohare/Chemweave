// Stand-in for the expatpp C++ wrapper that the Revvity ChemDraw library expects.
// Written for Chemweave's test harness so the library builds on plain libexpat (MIT) without
// the MPL-licensed expatpp source. It offers only what that library calls: a parser object
// with overridable callbacks and three XML_* member functions.
#ifndef CHEMWEAVE_EXPATPP_STANDIN_H
#define CHEMWEAVE_EXPATPP_STANDIN_H

#include <expat.h>

class expatpp {
public:
  explicit expatpp(bool createParser = true) : parser_(nullptr) {
    if (createParser) {
      parser_ = XML_ParserCreate(nullptr);
      XML_SetUserData(parser_, this);
      XML_SetElementHandler(parser_, onStart, onEnd);
      XML_SetCharacterDataHandler(parser_, onChars);
      XML_SetProcessingInstructionHandler(parser_, onPi);
      XML_SetDefaultHandlerExpand(parser_, onDefault);
      XML_SetNotStandaloneHandler(parser_, onNotStandalone);
    }
  }
  virtual ~expatpp() {
    if (parser_) XML_ParserFree(parser_);
  }
  expatpp(const expatpp &) = delete;
  expatpp &operator=(const expatpp &) = delete;

  virtual void startElement(const XML_Char *, const XML_Char **) {}
  virtual void endElement(const XML_Char *) {}
  virtual void charData(const XML_Char *, int) {}
  virtual void processingInstruction(const XML_Char *, const XML_Char *) {}
  virtual void defaultHandler(const XML_Char *, int) {}
  virtual int notStandaloneHandler() { return 1; }

  XML_Status XML_Parse(const char *s, int len, int isFinal) {
    return ::XML_Parse(parser_, s, len, isFinal);
  }
  XML_Error XML_GetErrorCode() { return ::XML_GetErrorCode(parser_); }
  XML_Size XML_GetCurrentLineNumber() { return ::XML_GetCurrentLineNumber(parser_); }

private:
  static expatpp *self(void *p) { return static_cast<expatpp *>(p); }
  static void XMLCALL onStart(void *p, const XML_Char *n, const XML_Char **a) { self(p)->startElement(n, a); }
  static void XMLCALL onEnd(void *p, const XML_Char *n) { self(p)->endElement(n); }
  static void XMLCALL onChars(void *p, const XML_Char *s, int len) { self(p)->charData(s, len); }
  static void XMLCALL onPi(void *p, const XML_Char *t, const XML_Char *d) { self(p)->processingInstruction(t, d); }
  static void XMLCALL onDefault(void *p, const XML_Char *s, int len) { self(p)->defaultHandler(s, len); }
  static int XMLCALL onNotStandalone(void *p) { return self(p)->notStandaloneHandler(); }

  XML_Parser parser_;
};

#endif
