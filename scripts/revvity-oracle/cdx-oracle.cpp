// Chemweave test harness: reads a .cdx or .cdxml file with the Revvity ChemDraw library
// (BSD 3-Clause) and writes it back out as .cdx or .cdxml. Used only by tests; never shipped.
//
//   cdx-oracle <input.cdx|input.cdxml> <output.cdx|output.cdxml>
//       Exit 0 on success; 1 with a message on stderr when the library refuses the input.
//   cdx-oracle --names <input.cdxml>
//       Prints each element name, and each element@attribute name, in the file that the library
//       does not know (one per line, each once), so its reader skips it. The text-style, font and
//       color elements (s, font, color) have readers of their own and are not looked at.
#include <fstream>
#include <iostream>
#include <iterator>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <set>
#include <string>
#include <cctype>
#include <clocale>
#include <cstring>
#include <sys/resource.h>

#include "CDXMLParser.h"
#include "CDXStdObjects.h"
#include "CDXIO.h"
#include "CDXConstants.h"

static bool endsWith(const std::string &s, const std::string &tail) {
  if (s.size() < tail.size()) return false;
  for (size_t i = 0; i < tail.size(); ++i) {
    if (std::tolower(static_cast<unsigned char>(s[s.size() - tail.size() + i])) != tail[i]) return false;
  }
  return true;
}

static std::unique_ptr<CDXDocument> readDoc(const std::string &path) {
  std::ifstream in(path, std::ios::binary);
  if (!in) throw std::runtime_error("cannot open " + path);
  if (endsWith(path, ".cdxml")) {
    std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    CDXMLParser parser;
    if (!parser.XML_Parse(text.data(), static_cast<int>(text.size()), true)) {
      std::ostringstream os;
      os << "XML error at line " << parser.XML_GetCurrentLineNumber() << ": "
         << XML_ErrorString(parser.XML_GetErrorCode());
      throw std::runtime_error(os.str());
    }
    std::unique_ptr<CDXDocument> doc = parser.ReleaseDocument();
    if (!doc) throw std::runtime_error("no CDXML document element");
    return doc;
  }
  CDXistream src(in);
  std::unique_ptr<CDXDocument> doc(CDXReadDocFromStorage(src, true));
  if (!doc) throw std::runtime_error("no CDX document object");
  return doc;
}

static void writeDoc(const CDXDocument &doc, const std::string &path) {
  std::ofstream out(path, std::ios::binary | std::ios::trunc);
  if (!out) throw std::runtime_error("cannot write " + path);
  if (endsWith(path, ".cdxml")) {
    out << kCDXML_HeaderString;
    XMLDataSink sink(out);
    doc.XMLWrite(sink);
  } else {
    CDXostream sink(out);
    CDXWriteDocToStorage(&doc, sink);
  }
  if (!out) throw std::runtime_error("write failed: " + path);
}

struct NameScan {
  std::set<std::string> unknown;
  int skipDepth = 0;  // inside an element the library does not know, or one with its own reader
};

static void XMLCALL scanStart(void *p, const XML_Char *name, const XML_Char **atts) {
  NameScan &scan = *static_cast<NameScan *>(p);
  if (scan.skipDepth > 0) { ++scan.skipDepth; return; }
  static const char *own[] = {"CDXML", "s", "fonttable", "font", "colortable", "color", "represent"};
  bool special = false;
  for (const char *o : own) special = special || std::strcmp(name, o) == 0;
  if (!special) {
    CDXTag tag = CDXMLObjectIDTranslator::GetTranslator()->XMLObjectID(name);
    if (tag == 0 || tag == kCDXObj_UnknownObject) {
      scan.unknown.insert(name);
      scan.skipDepth = 1;
      return;
    }
  }
  if (std::strcmp(name, "CDXML") != 0 && special) { scan.skipDepth = 1; return; }
  for (const XML_Char **a = atts; *a; a += 2) {
    if (std::strcmp(a[0], "id") != 0 && CDXMLAttributeID(a[0]) == 0) scan.unknown.insert(std::string(name) + "@" + a[0]);
  }
}

static void XMLCALL scanEnd(void *p, const XML_Char *) {
  NameScan &scan = *static_cast<NameScan *>(p);
  if (scan.skipDepth > 0) --scan.skipDepth;
}

static int listUnknownNames(const std::string &path) {
  std::ifstream in(path, std::ios::binary);
  if (!in) { std::cerr << "cannot open " << path << "\n"; return 1; }
  std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
  NameScan scan;
  XML_Parser parser = XML_ParserCreate(nullptr);
  XML_SetUserData(parser, &scan);
  XML_SetElementHandler(parser, scanStart, scanEnd);
  const bool ok = XML_Parse(parser, text.data(), static_cast<int>(text.size()), 1) != XML_STATUS_ERROR;
  if (!ok) std::cerr << "refused: XML error at line " << XML_GetCurrentLineNumber(parser) << ": " << XML_ErrorString(XML_GetErrorCode(parser)) << "\n";
  XML_ParserFree(parser);
  if (!ok) return 1;
  for (const std::string &n : scan.unknown) std::cout << n << "\n";
  return 0;
}

int main(int argc, char **argv) {
  // a file the library loops on fails here at 1 GB instead of filling the computer's memory
  struct rlimit cap = {1UL << 30, 1UL << 30};
  setrlimit(RLIMIT_AS, &cap);
  // The library turns text to UTF-8 with mbrtowc, which in the default "C" locale stops at the
  // first byte above 0x7F and drops the rest of the text. ChemDraw's text is UTF-8 here.
  if (!std::setlocale(LC_ALL, "C.UTF-8") && !std::setlocale(LC_ALL, "en_US.UTF-8")) {
    std::cerr << "no UTF-8 locale (C.UTF-8 or en_US.UTF-8) on this computer\n";
    return 2;
  }
  if (argc == 3 && std::strcmp(argv[1], "--names") == 0) return listUnknownNames(argv[2]);
  if (argc != 3) {
    std::cerr << "usage: cdx-oracle <input.cdx|.cdxml> <output.cdx|.cdxml>, or cdx-oracle --names <input.cdxml>\n";
    return 2;
  }
  try {
    std::unique_ptr<CDXDocument> doc = readDoc(argv[1]);
    writeDoc(*doc, argv[2]);
    return 0;
  } catch (const std::exception &e) {
    std::cerr << "refused: " << e.what() << "\n";
  } catch (...) {
    std::cerr << "refused: unknown exception\n";
  }
  return 1;
}
