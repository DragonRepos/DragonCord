TARGET := iphone:clang:latest:14.0
SDK = iPhoneOS14.5
ARCHS = arm64
INSTALL_TARGET_PROCESSES = Discord
THEOS_PACKAGE_SCHEME = rootless
FINALPACKAGE = 1

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = DragonCord

DragonCord_FILES = $(wildcard Sources/*.x Sources/*.xm Sources/*.m Sources/*.mm Sources/**/*.x Sources/**/*.xm Sources/**/*.m Sources/**/*.mm)
DragonCord_CFLAGS = -fobjc-arc -DPACKAGE_VERSION='@"$(THEOS_PACKAGE_BASE_VERSION)"' -I$(THEOS_PROJECT_DIR)/Headers
DragonCord_CCFLAGS = -std=c++17 -Wno-c++11-narrowing -I$(THEOS_PROJECT_DIR)/Headers
DragonCord_FRAMEWORKS = Foundation UIKit CoreGraphics CoreText CoreFoundation QuartzCore UniformTypeIdentifiers Security AuthenticationServices
DragonCord_LDFLAGS = -undefined dynamic_lookup

# The key signed bundle releases are checked with (bundle/scripts/sign-release.mjs). DRAGONCORD_REQUIRE_SIGNED=1 also refuses
# a published bundle that has no signed release.
DRAGONCORD_RELEASE_KEY ?= $(shell cat $(THEOS_PROJECT_DIR)/../bundle/release-key.pub)
DragonCord_CFLAGS += -DDRAGONCORD_RELEASE_KEY='@"$(DRAGONCORD_RELEASE_KEY)"'
ifdef DRAGONCORD_REQUIRE_SIGNED
DragonCord_CFLAGS += -DDRAGONCORD_REQUIRE_SIGNED=1
endif

# A custom bundle link (loader.json, the recovery menu) is taken only by builds made with this: a developer's, and the
# simulator test's. A release build loads the published, signed bundle only
ifdef DRAGONCORD_ALLOW_CUSTOM_BUNDLE
DragonCord_CFLAGS += -DDRAGONCORD_ALLOW_CUSTOM_BUNDLE=1
endif

# The simulator test's build (Tests/run.sh) downloads the bundle from its own server
ifdef DRAGONCORD_BUNDLE_URL
DragonCord_CFLAGS += -DDRAGONCORD_BUNDLE_URL='@"$(DRAGONCORD_BUNDLE_URL)"'
endif

include $(THEOS_MAKE_PATH)/tweak.mk

after-stage::
	$(ECHO_NOTHING)find $(THEOS_STAGING_DIR) -name ".DS_Store" -delete$(ECHO_END)
